use std::any::Any;
use std::fmt;
use std::future::Future;
use std::panic::AssertUnwindSafe;
use std::sync::OnceLock;

use futures::FutureExt;
use futures::channel::oneshot;
use thiserror::Error;
use tokio::runtime::{Builder, Handle, Runtime};
use tokio::task::{AbortHandle, JoinHandle};

/// Lỗi khi khởi tạo hoặc chờ tác vụ chạy qua `RuntimeBridge`.
#[derive(Debug, Error)]
pub enum BridgeError {
    #[error("failed to initialize tokio runtime: {0}")]
    RuntimeInit(#[from] std::io::Error),
    #[error("tokio task panicked: {0}")]
    Panicked(String),
    #[error("tokio task was canceled before completion")]
    Canceled,
}

struct AbortOnDrop(Option<AbortHandle>);

impl AbortOnDrop {
    fn disarm(&mut self) {
        self.0 = None;
    }
}

impl Drop for AbortOnDrop {
    fn drop(&mut self) {
        if let Some(handle) = self.0.take() {
            handle.abort();
        }
    }
}

/// Sở hữu một `tokio::runtime::Runtime` đa luồng dùng chung cho backend và nối kết quả sang
/// các executor khác (như GPUI) thông qua `futures::channel::oneshot`.
pub struct RuntimeBridge {
    runtime: Runtime,
}

impl RuntimeBridge {
    /// Trả về thực thể `RuntimeBridge` toàn cục duy nhất (khởi tạo lười qua `OnceLock`).
    pub fn global() -> &'static RuntimeBridge {
        static GLOBAL: OnceLock<RuntimeBridge> = OnceLock::new();
        GLOBAL.get_or_init(|| match Self::new() {
            Ok(bridge) => bridge,
            Err(err) => panic!("failed to start global amdpit-rt tokio runtime: {err}"),
        })
    }

    /// Tạo một `RuntimeBridge` độc lập với tên luồng `amdpit-rt`.
    pub fn new() -> Result<Self, BridgeError> {
        let runtime = Builder::new_multi_thread()
            .enable_all()
            .thread_name("amdpit-rt")
            .build()?;
        Ok(Self { runtime })
    }

    pub fn handle(&self) -> Handle {
        self.runtime.handle().clone()
    }

    pub fn spawn<F>(&self, fut: F) -> JoinHandle<F::Output>
    where
        F: Future + Send + 'static,
        F::Output: Send + 'static,
    {
        self.runtime.spawn(fut)
    }

    pub fn spawn_blocking<F, R>(&self, f: F) -> JoinHandle<R>
    where
        F: FnOnce() -> R + Send + 'static,
        R: Send + 'static,
    {
        self.runtime.spawn_blocking(f)
    }

    /// Chạy `fut` trên một tác vụ Tokio duy nhất và trả future nhận kết quả qua `futures::channel::oneshot`,
    /// cho phép executor ngoài tokio (ví dụ GPUI) `.await` trực tiếp mà không cần tokio context.
    ///
    /// Nếu future trả về bị drop trước khi hoàn tất, tác vụ Tokio sẽ tự động bị `abort()`.
    pub fn run<F, T>(&self, fut: F) -> impl Future<Output = Result<T, BridgeError>> + Send + 'static
    where
        F: Future<Output = T> + Send + 'static,
        T: Send + 'static,
    {
        let (rx, abort_handle) = self.spawn_bridged(fut);
        let mut guard = AbortOnDrop(Some(abort_handle));
        async move {
            let result = match rx.await {
                Ok(outcome) => outcome,
                Err(_) => Err(BridgeError::Canceled),
            };
            guard.disarm();
            result
        }
    }

    /// Tương tự [`RuntimeBridge::run`], nhưng tác vụ Tokio tiếp tục chạy độc lập đến khi hoàn tất
    /// ngay cả khi caller drop future trả về (dùng cho thao tác nền/ghi bền vững không muốn bị hủy giữa chừng).
    pub fn run_detached<F, T>(
        &self,
        fut: F,
    ) -> impl Future<Output = Result<T, BridgeError>> + Send + 'static
    where
        F: Future<Output = T> + Send + 'static,
        T: Send + 'static,
    {
        let (rx, _abort_handle) = self.spawn_bridged(fut);
        async move {
            match rx.await {
                Ok(outcome) => outcome,
                Err(_) => Err(BridgeError::Canceled),
            }
        }
    }

    fn spawn_bridged<F, T>(&self, fut: F) -> (oneshot::Receiver<Result<T, BridgeError>>, AbortHandle)
    where
        F: Future<Output = T> + Send + 'static,
        T: Send + 'static,
    {
        let (tx, rx) = oneshot::channel::<Result<T, BridgeError>>();
        let join = self.runtime.spawn(async move {
            let outcome = match AssertUnwindSafe(fut).catch_unwind().await {
                Ok(value) => Ok(value),
                Err(payload) => {
                    let msg = panic_payload_to_string(payload);
                    tracing::error!(panic = %msg, "tokio task panicked inside RuntimeBridge::run");
                    Err(BridgeError::Panicked(msg))
                }
            };
            let _ = tx.send(outcome);
        });
        (rx, join.abort_handle())
    }
}

impl fmt::Debug for RuntimeBridge {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("RuntimeBridge")
            .field("thread_name", &"amdpit-rt")
            .finish()
    }
}

fn panic_payload_to_string(payload: Box<dyn Any + Send>) -> String {
    if let Some(msg) = payload.downcast_ref::<&str>() {
        (*msg).to_owned()
    } else if let Some(msg) = payload.downcast_ref::<String>() {
        msg.clone()
    } else {
        "unknown panic payload".to_owned()
    }
}

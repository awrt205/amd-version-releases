use std::any::Any;
use std::fmt;
use std::future::Future;
use std::sync::OnceLock;

use futures::channel::oneshot;
use thiserror::Error;
use tokio::runtime::{Builder, Handle, Runtime};
use tokio::task::JoinHandle;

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

    /// Chạy `fut` trên runtime tokio và trả future nhận kết quả qua `futures::channel::oneshot`,
    /// cho phép executor ngoài tokio (ví dụ GPUI) `.await` trực tiếp mà không cần tokio context.
    pub fn run<F, T>(&self, fut: F) -> impl Future<Output = Result<T, BridgeError>> + Send + 'static
    where
        F: Future<Output = T> + Send + 'static,
        T: Send + 'static,
    {
        let handle = self.runtime.handle().clone();
        let (tx, rx) = oneshot::channel::<Result<T, BridgeError>>();
        let inner = handle.spawn(fut);
        handle.spawn(async move {
            let outcome = match inner.await {
                Ok(value) => Ok(value),
                Err(join_err) if join_err.is_panic() => {
                    let msg = panic_payload_to_string(join_err.into_panic());
                    tracing::error!(panic = %msg, "tokio task panicked inside RuntimeBridge::run");
                    Err(BridgeError::Panicked(msg))
                }
                Err(_) => Err(BridgeError::Canceled),
            };
            let _ = tx.send(outcome);
        });

        async move {
            match rx.await {
                Ok(outcome) => outcome,
                Err(_) => Err(BridgeError::Canceled),
            }
        }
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

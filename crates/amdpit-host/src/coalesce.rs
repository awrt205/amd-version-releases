use std::collections::HashMap;
use std::hash::{Hash, Hasher};

use crate::event::{BackendEvent, EventName, EventTarget};

#[derive(Clone, Debug, Eq)]
struct CoalesceKey {
    name: EventName,
    target: EventTarget,
}

impl PartialEq for CoalesceKey {
    fn eq(&self, other: &Self) -> bool {
        let Self { name, target } = self;
        let Self {
            name: other_name,
            target: other_target,
        } = other;
        name == other_name && target == other_target
    }
}

impl Hash for CoalesceKey {
    fn hash<H: Hasher>(&self, state: &mut H) {
        let Self { name, target } = self;
        name.hash(state);
        target.hash(state);
    }
}

/// Gom các sự kiện cùng `EventName` và `EventTarget` trong một khung hình, chỉ giữ payload mới nhất
/// và bảo toàn thứ tự xuất hiện đầu tiên. Thuần đồng bộ, không dùng timer.
#[derive(Debug, Default)]
pub struct EventCoalescer {
    slots: HashMap<CoalesceKey, usize>,
    events: Vec<BackendEvent>,
}

impl EventCoalescer {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn push(&mut self, event: BackendEvent) {
        let key = CoalesceKey {
            name: event.name.clone(),
            target: event.target.clone(),
        };
        if let Some(&index) = self.slots.get(&key)
            && let Some(slot) = self.events.get_mut(index)
        {
            *slot = event;
            return;
        }
        let index = self.events.len();
        self.slots.insert(key, index);
        self.events.push(event);
    }

    pub fn drain(&mut self) -> Vec<BackendEvent> {
        self.slots.clear();
        std::mem::take(&mut self.events)
    }

    pub fn len(&self) -> usize {
        self.events.len()
    }

    pub fn is_empty(&self) -> bool {
        self.events.is_empty()
    }

    pub fn clear(&mut self) {
        self.slots.clear();
        self.events.clear();
    }
}

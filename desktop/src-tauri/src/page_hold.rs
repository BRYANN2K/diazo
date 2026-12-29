//! A page that holds work nobody saved keeps the app open until the person has
//! answered its question (src/lib/navigate.ts): quitting, closing the window
//! and the native update dialog's Restart Now ask it first. The update card is
//! the page's own, so there the page asks before it calls `update_restart`.
//!
//! The page and the shell are not of the same age, so the shell holds only for
//! a page that said so with `page_hold`, and forgets it at every page load. A
//! page older than this never says it and nothing changes for it; a shell
//! older than this does not advertise `__DIAZO_PAGE_HOLD__` and is told
//! nothing.
//!
//! What was asked for reaches the page as a `page-leave` event, `"quit"`,
//! `"close"` or `"update"`. The page answers at once with `page_hold`, which
//! says that it is alive and whether it still holds something, and later, if
//! the person leaves after all, with `page_leave`. A page that does not answer
//! within `ANSWER` is frozen and cannot save anything either: the shell then
//! does what was asked for.
//!
//! A restart is never held here (Tauri ignores `prevent_exit` for one).
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

const EVENT: &str = "page-leave";
const ANSWER: Duration = Duration::from_secs(5);

/// The way out that was asked for.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Way {
    Quit,
    Close,
    Update,
}

#[derive(Default)]
pub struct PageHold(Mutex<Hold>);

impl PageHold {
    fn with<T>(&self, run: impl FnOnce(&mut Hold) -> T) -> T {
        run(&mut self.0.lock().unwrap_or_else(|e| e.into_inner()))
    }
}

#[derive(Default)]
struct Hold {
    held: bool,
    /// The question the page has not answered yet, by its number.
    waiting: Option<u64>,
    asked: u64,
}

#[derive(Debug, PartialEq)]
enum Ask {
    /// Nothing is held: go.
    Go,
    /// The page has to be asked; the number is for `silent`.
    Page(u64),
    /// It was asked a moment ago and has not answered yet.
    Waiting,
}

impl Hold {
    /// The page says whether it holds something, which also answers a question.
    fn told(&mut self, held: bool) {
        self.held = held;
        self.waiting = None;
    }

    fn ask(&mut self) -> Ask {
        if !self.held {
            return Ask::Go;
        }
        if self.waiting.is_some() {
            return Ask::Waiting;
        }
        self.asked += 1;
        self.waiting = Some(self.asked);
        Ask::Page(self.asked)
    }

    /// Whether question `number` never got its answer. It lets go then.
    fn silent(&mut self, number: u64) -> bool {
        let silent = self.waiting == Some(number);
        if silent {
            self.told(false);
        }
        silent
    }
}

/// Whether the page holds the app: it is then asked, and what was asked for
/// must not happen now. Callable from the event loop: it only starts a task.
pub fn ask(app: &AppHandle, way: Way) -> bool {
    let number = match app.state::<PageHold>().with(Hold::ask) {
        Ask::Go => return false,
        Ask::Waiting => return true,
        Ask::Page(number) => number,
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        // the question must be seen, also when the window is minimized
        crate::focus_main_window(&app);
        let _ = app.emit(EVENT, way);
        tokio::time::sleep(ANSWER).await;
        if app.state::<PageHold>().with(|hold| hold.silent(number)) {
            let _ = go(app, way).await;
        }
    });
    true
}

async fn go(app: AppHandle, way: Way) -> Result<(), String> {
    match way {
        Way::Quit => app.exit(0),
        Way::Close => {
            if let Some(window) = app.get_webview_window("main") {
                window.close().map_err(|e| e.to_string())?;
            }
        }
        Way::Update => crate::updates::update_restart(app).await?,
    }
    Ok(())
}

/// A page load starts out with nothing held until the new page says otherwise.
pub fn page_loading(app: &AppHandle) {
    app.state::<PageHold>().with(|hold| hold.told(false));
}

/// Whether the page holds work that is not saved.
#[tauri::command]
pub fn page_hold(app: AppHandle, held: bool) {
    app.state::<PageHold>().with(|hold| hold.told(held));
}

/// The person leaves after all. Fails only for an update that could not be
/// installed: the page is still there then, and says again what it holds.
#[tauri::command]
pub async fn page_leave(app: AppHandle, way: Way) -> Result<(), String> {
    app.state::<PageHold>().with(|hold| hold.told(false));
    go(app, way).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn holding() -> Hold {
        let mut hold = Hold::default();
        hold.told(true);
        hold
    }

    #[test]
    fn a_page_that_said_nothing_never_holds_the_app() {
        assert_eq!(Hold::default().ask(), Ask::Go);
    }

    #[test]
    fn holds_until_the_page_lets_go() {
        let mut hold = holding();
        assert_eq!(hold.ask(), Ask::Page(1));
        hold.told(true);
        assert!(!hold.silent(1), "it answered");
        assert_eq!(hold.ask(), Ask::Page(2), "one stayed: it asks again");
        hold.told(false);
        assert_eq!(hold.ask(), Ask::Go);
    }

    #[test]
    fn a_page_that_does_not_answer_lets_go() {
        let mut hold = holding();
        assert_eq!(hold.ask(), Ask::Page(1));
        assert_eq!(hold.ask(), Ask::Waiting, "a second press waits no longer");
        assert!(hold.silent(1));
        assert_eq!(hold.ask(), Ask::Go);
    }

    #[test]
    fn an_old_question_does_not_end_a_new_one() {
        let mut hold = holding();
        assert_eq!(hold.ask(), Ask::Page(1));
        hold.told(true);
        assert_eq!(hold.ask(), Ask::Page(2));
        assert!(!hold.silent(1));
        assert!(hold.silent(2));
    }

    #[test]
    fn the_page_reads_and_writes_the_way_out_as_one_word() {
        for (way, word) in [
            (Way::Quit, "\"quit\""),
            (Way::Close, "\"close\""),
            (Way::Update, "\"update\""),
        ] {
            assert_eq!(serde_json::to_string(&way).unwrap(), word);
            assert_eq!(serde_json::from_str::<Way>(word).unwrap(), way);
        }
    }
}

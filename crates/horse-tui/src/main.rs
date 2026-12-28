//! HORSE TUI (spec §15: Ratatui — fast practitioner inspection & interruption).
//! First practitioner interface; shares the canonical API. NOT a security boundary.
//! Usage: horse-tui [api_base_url]  (default http://127.0.0.1:8000) — press q to quit, r to refresh.
use crossterm::{event::{self, Event, KeyCode}, terminal::{disable_raw_mode, enable_raw_mode, EnterAlternateScreen, LeaveAlternateScreen}, ExecutableCommand};
use ratatui::{prelude::*, widgets::{Block, Borders, Paragraph}};
use std::{io::stdout, time::Duration};

fn fetch_health(base: &str) -> String {
    reqwest::blocking::get(format!("{base}/health"))
        .and_then(|r| r.text()).unwrap_or_else(|e| format!("unavailable: {e} (fail closed, ADR-009)"))
}

fn main() -> std::io::Result<()> {
    let base = std::env::args().nth(1).unwrap_or_else(|| "http://127.0.0.1:8000".into());
    let mut status = fetch_health(&base);
    enable_raw_mode()?; stdout().execute(EnterAlternateScreen)?;
    let mut terminal = Terminal::new(CrosstermBackend::new(stdout()))?;
    loop {
        terminal.draw(|f| {
            let w = Paragraph::new(format!("HORSE supervisor console (TUI)\nAPI: {base}\nServer: {status}\n\nViews (§15/Table 19): engagement overview · scope ledger · evidence browser · review workbench · status & audit\n[q] quit  [r] refresh"))
                .block(Block::default().title("HORSE").borders(Borders::ALL));
            f.render_widget(w, f.area());
        })?;
        if event::poll(Duration::from_millis(200))? {
            if let Event::Key(k) = event::read()? {
                match k.code { KeyCode::Char('q') => break, KeyCode::Char('r') => status = fetch_health(&base), _ => {} }
            }
        }
    }
    disable_raw_mode()?; stdout().execute(LeaveAlternateScreen)?;
    Ok(())
}

//! The Decisions view's outcome filter lists the outcomes the gateway writes (`add-ui-decisions-and-quota-views`): every
//! error class named in `fn outcome` of `src/error.rs`, plus `ok` and `cancelled`, must be on the page's list, so a new
//! outcome cannot be added without the filter knowing it.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)] // test scaffolding

#[test]
fn every_outcome_the_gateway_writes_is_on_the_decisions_filter_list() {
    let source = std::fs::read_to_string("src/error.rs").unwrap();
    let start = source
        .find("pub fn outcome(&self)")
        .expect("fn outcome exists");
    let body = &source[start
        ..source[start..]
            .find("\n    }\n")
            .map(|n| start + n)
            .unwrap()];
    let names: Vec<&str> = body
        .lines()
        .filter(|l| l.contains("=> \""))
        .filter_map(|l| l.split('"').nth(1))
        .collect();
    assert!(
        names.len() >= 10,
        "found only {names:?}; the pattern in this test no longer matches fn outcome"
    );
    let page = std::fs::read_to_string("ui/src/decisions-query.ts").unwrap();
    let list = &page[page.find("export const OUTCOMES").unwrap()..];
    let list = &list[..list.find("] as const").unwrap()];
    for name in names.iter().chain(["ok", "cancelled"].iter()) {
        assert!(
            list.contains(&format!("\"{name}\"")),
            "`{name}` is written by the gateway but missing from OUTCOMES in ui/src/decisions-query.ts"
        );
    }
}

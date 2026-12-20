//! Looks for a newer release on GitHub and installs it: the Windows installer is downloaded and run, and the app closes so the installer can replace it.
use serde::Deserialize;
use std::{fs::File, io, process::Command, time::Duration};

const REPO: &str = "KoushikMallik-developer/techomato-connect-app";
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Clone)]
pub struct Found { pub version: String, pub notes: String, pub url: String }

pub enum Status { Idle, Checking, UpToDate, Available(Found), Installing, Failed(String) }

#[derive(Deserialize)]
struct Asset { name: String, browser_download_url: String }
#[derive(Deserialize)]
struct Release { tag_name: String, body: Option<String>, #[serde(default)] assets: Vec<Asset> }

/// "v1.4.2" or "1.4.2-rc1" as numbers; anything unreadable counts as 0.
fn parse(v: &str) -> [u64; 3] {
    let mut n = [0; 3];
    for (i, p) in v.trim_start_matches('v').split(['-', '+']).next().unwrap_or("").split('.').take(3).enumerate() { n[i] = p.parse().unwrap_or(0) }
    n
}

pub fn newer(current: &str, latest: &str) -> bool { parse(latest) > parse(current) }

/// GitHub's Markdown as plain text: no links to the diff or to pull requests, no heading or bold marks.
fn plain(body: &str) -> String {
    let lines: Vec<String> = body.lines().map(str::trim).filter(|l| !l.starts_with("**Full Changelog**") && !l.starts_with("<!--")).map(|l| {
        // " by @someone in https://…/pull/1" is how GitHub ends each line; any other link is the writer's own
        let l = match l.rsplit_once(" in https://") { Some((head, url)) if !url.contains(' ') && url.contains("/pull/") => head.rsplit_once(" by @").map_or(head, |(t, _)| t), _ => l };
        let heading = l.trim_start_matches('#');
        let l = if heading.len() < l.len() && heading.starts_with(' ') { heading.trim_start() } else { l };
        match l.strip_prefix("* ").or_else(|| l.strip_prefix("- ")) { Some(item) => format!("• {item}"), None => l.into() }.replace("**", "")
    }).collect();
    lines.join("\n").trim().into()
}

/// The release as an update, if it is newer and its installer is already attached (a release is created before its files are uploaded).
fn pick(r: Release, current: &str) -> Option<Found> {
    if !newer(current, &r.tag_name) { return None }
    let a = r.assets.into_iter().find(|a| a.name.ends_with("-setup.exe"))?;
    Some(Found { version: r.tag_name.trim_start_matches('v').into(), notes: plain(&r.body.unwrap_or_default()), url: a.browser_download_url })
}

fn agent(secs: u64) -> ureq::Agent { ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(secs))).build().into() }

pub fn check() -> Result<Option<Found>, String> {
    let url = format!("https://api.github.com/repos/{REPO}/releases/latest");
    match agent(15).get(&url).header("Accept", "application/vnd.github+json").call() {
        Ok(mut res) => res.body_mut().read_json::<Release>().map(|r| pick(r, VERSION)).map_err(|e| format!("Couldn't read the release: {e}")),
        Err(ureq::Error::StatusCode(404)) => Ok(None), // nothing released yet
        Err(e) => Err(format!("Couldn't reach GitHub: {e}")),
    }
}

/// Downloads the installer and starts it. The caller then exits, so the installer can replace the running program and start the new one.
pub fn install(url: &str) -> Result<(), String> {
    if !url.starts_with(&format!("https://github.com/{REPO}/releases/download/")) { return Err("The update is not from the Techomato release page.".into()) }
    let path = std::env::temp_dir().join("techomato-connect-update.exe");
    let mut res = agent(600).get(url).call().map_err(|e| format!("Couldn't download the update: {e}"))?;
    let mut file = File::create(&path).map_err(|e| format!("Couldn't save the update: {e}"))?;
    io::copy(&mut res.body_mut().as_reader(), &mut file).map_err(|e| format!("The download stopped: {e}"))?;
    drop(file);
    Command::new(&path).args(["/SILENT", "/CLOSEAPPLICATIONS", "/relaunch=1"]).spawn().map(|_| ()).map_err(|e| format!("Couldn't start the installer: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(tag: &str, files: &[&str]) -> Release {
        Release { tag_name: tag.into(), body: Some("Notes".into()), assets: files.iter().map(|f| Asset { name: (*f).into(), browser_download_url: format!("https://github.com/{REPO}/releases/download/{tag}/{f}") }).collect() }
    }

    #[test]
    fn compares_versions_as_numbers_not_text() {
        assert!(newer("0.1.0", "v0.2.0"));
        assert!(newer("0.9.0", "0.10.0")); // text order would say 0.10 < 0.9
        assert!(!newer("1.2.3", "1.2.3"));
        assert!(!newer("1.2.3", "1.2.2"));
        assert!(!newer("1.2.3", "garbage"));
    }

    #[test]
    fn shows_release_notes_without_markdown() {
        let generated = "## What's Changed\r\n* Fix login by @ana in https://github.com/o/r/pull/1\r\n\r\n**Full Changelog**: https://github.com/o/r/compare/v1...v2";
        assert_eq!(plain(generated), "What's Changed\n• Fix login");
        assert_eq!(plain("**Full Changelog**: https://github.com/o/r/compare/v1...v2"), "");
        assert_eq!(plain("Fixes #3 in the **thread** panel"), "Fixes #3 in the thread panel");
        assert_eq!(plain("See what changed in https://connect.techomato.com"), "See what changed in https://connect.techomato.com");
    }

    #[test]
    fn offers_only_a_newer_release_that_has_its_installer() {
        let file = "techomato-connect_1.0.0_windows-x64-setup.exe";
        assert_eq!(pick(release("v1.0.0", &[file, "techomato-connect_1.0.0_android.apk"]), "0.1.0").unwrap().version, "1.0.0");
        assert!(pick(release("v1.0.0", &["techomato-connect_1.0.0_android.apk"]), "0.1.0").is_none()); // installer still uploading
        assert!(pick(release("v1.0.0", &[file]), "1.0.0").is_none()); // already on it
        assert!(pick(release("v1.0.0", &["techomato-connect_1.0.0_windows-x64.msi"]), "0.1.0").is_none()); // the .msi is not the updater
    }
}

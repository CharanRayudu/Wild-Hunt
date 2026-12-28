//! Information model & state machines (spec §13, §14.1, Tables 6/17).
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RunStatus { Authorized, Running, Completed, Incomplete, Failed, Stopped }

impl RunStatus {
    pub fn as_str(&self) -> &'static str {
        match self { Self::Authorized=>"authorized", Self::Running=>"running", Self::Completed=>"completed",
                     Self::Incomplete=>"incomplete", Self::Failed=>"failed", Self::Stopped=>"stopped" }
    }
    /// Run: authorized → running → completed|incomplete|failed|stopped (§14.1)
    pub fn can_transition(&self, to: Self) -> bool {
        matches!((self, to),
            (Self::Authorized, Self::Running) | (Self::Authorized, Self::Stopped)
            | (Self::Running, Self::Completed) | (Self::Running, Self::Incomplete)
            | (Self::Running, Self::Failed) | (Self::Running, Self::Stopped))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ClaimStatus { Unreviewed, Confirmed, Rejected, Inconclusive }
impl ClaimStatus { pub fn as_str(&self) -> &'static str {
    match self { Self::Unreviewed=>"unreviewed", Self::Confirmed=>"confirmed", Self::Rejected=>"rejected", Self::Inconclusive=>"inconclusive" } } }

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CoverageStatus { NotAssessed, Assessed, Inconclusive, Excluded }
impl CoverageStatus {
    pub fn as_str(&self) -> &'static str {
        match self { Self::NotAssessed=>"not_assessed", Self::Assessed=>"assessed", Self::Inconclusive=>"inconclusive", Self::Excluded=>"excluded" }
    }
    /// Coverage: not_assessed → assessed|inconclusive|excluded (§14.1)
    pub fn can_transition(&self, to: Self) -> bool {
        matches!((self, to), (Self::NotAssessed, Self::Assessed) | (Self::NotAssessed, Self::Inconclusive) | (Self::NotAssessed, Self::Excluded))
    }
}

/// Scope semantics (Table 14). Only `Included` authorizes work; unknown/conflict deny.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScopeDisposition { Included, Excluded, Unknown, Conflict }
impl ScopeDisposition { pub fn as_str(&self) -> &'static str {
    match self { Self::Included=>"included", Self::Excluded=>"excluded", Self::Unknown=>"unknown", Self::Conflict=>"conflict" } } }

#[cfg(test)]
mod tests {
    use super::*;
    /// Gate tests (§9/§18): state machines must reject illegal transitions.
    #[test]
    fn run_transitions() {
        assert!(RunStatus::Authorized.can_transition(RunStatus::Running));
        assert!(RunStatus::Running.can_transition(RunStatus::Stopped));
        assert!(!RunStatus::Stopped.can_transition(RunStatus::Completed)); // stopped != completed (§14)
        assert!(!RunStatus::Completed.can_transition(RunStatus::Running));
    }
    #[test]
    fn coverage_transitions() {
        assert!(CoverageStatus::NotAssessed.can_transition(CoverageStatus::Excluded));
        assert!(!CoverageStatus::Assessed.can_transition(CoverageStatus::NotAssessed));
    }
    #[test]
    fn ai_role_is_not_reviewer_or_policy() {
        assert_ne!(Role::parse("ai_service"), Role::IndependentReviewer);
        assert_ne!(Role::parse("ai_service"), Role::ApplicationOwner);
    }
}

/// Roles & authority (Table 8).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role { SecurityArchitect, ApplicationOwner, Supervisor, IndependentReviewer, AiService, ApprovedTestService, Operator }
impl Role {
    pub fn parse(s: &str) -> Self {
        match s { "security_architect"=>Self::SecurityArchitect, "application_owner"=>Self::ApplicationOwner,
                  "supervisor"=>Self::Supervisor, "independent_reviewer"=>Self::IndependentReviewer,
                  "ai_service"=>Self::AiService, "approved_test_service"=>Self::ApprovedTestService, _=>Self::Operator }
    }
    pub fn as_str(&self) -> &'static str {
        match self { Self::SecurityArchitect=>"security_architect", Self::ApplicationOwner=>"application_owner",
                     Self::Supervisor=>"supervisor", Self::IndependentReviewer=>"independent_reviewer",
                     Self::AiService=>"ai_service", Self::ApprovedTestService=>"approved_test_service", Self::Operator=>"operator" }
    }
}

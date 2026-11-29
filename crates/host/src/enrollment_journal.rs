//! Explicitly unavailable native enrollment adapter.
//! A filesystem journal alone cannot attest rollback resistance or user consent.
//! No production adapter may initialize or persist enrollment without an
//! independently authorized protected OS transaction boundary.

use super::{AssociationError, EpochState, EpochStore};

/// Fail-closed placeholder until a trusted OS authority is enrolled.
pub(super) struct UnavailableEnrollment;

impl EpochStore for UnavailableEnrollment {
    fn load(
        &mut self,
        _leaf: &[u8; 32],
        _enrolled_key: &[u8; 32],
    ) -> Result<EpochState, AssociationError> {
        Err(AssociationError::EpochStateUnavailable)
    }

    fn compare_and_commit(
        &mut self,
        _expected: &EpochState,
        _next: u64,
    ) -> Result<(), AssociationError> {
        Err(AssociationError::EpochStateUnavailable)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tls_association::LocalEnrollment;

    #[test]
    fn unavailable_adapter_never_loads_or_commits_even_plausible_records() {
        let mut store = UnavailableEnrollment;
        let expected = EpochState {
            leaf_cert_sha256: [1; 32],
            high_water: 0,
            enrollment: LocalEnrollment {
                verifying_key: [2; 32],
                revision: 1,
                active: true,
            },
        };
        assert_eq!(
            store.load(
                &expected.leaf_cert_sha256,
                &expected.enrollment.verifying_key
            ),
            Err(AssociationError::EpochStateUnavailable)
        );
        assert_eq!(
            store.compare_and_commit(&expected, 1),
            Err(AssociationError::EpochStateUnavailable)
        );
    }
}

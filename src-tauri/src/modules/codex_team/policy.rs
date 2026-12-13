use super::schema::{TeamError, TeamErrorCode, TeamMember, TeamMutationCapabilities};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TeamRole {
    AccountOwner,
    AccountAdmin,
    StandardUser,
    Unknown,
}

impl TeamRole {
    pub fn parse(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "account-owner" | "owner" => Self::AccountOwner,
            "account-admin" | "admin" => Self::AccountAdmin,
            "standard-user" | "member" => Self::StandardUser,
            _ => Self::Unknown,
        }
    }

    pub fn rank(self) -> u8 {
        match self {
            Self::AccountOwner => 3,
            Self::AccountAdmin => 2,
            Self::StandardUser => 1,
            Self::Unknown => 0,
        }
    }

    pub fn as_api_str(self) -> &'static str {
        match self {
            Self::AccountOwner => "account-owner",
            Self::AccountAdmin => "account-admin",
            Self::StandardUser => "standard-user",
            Self::Unknown => "standard-user",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TeamOperation {
    Invite,
    ResendInvite,
    CancelInvite,
    AcceptRequest,
    AcceptAllRequests,
    ChangeRole,
    ChangeSeat,
    RemoveMember,
    BulkRemove,
}

#[derive(Debug, Clone)]
pub struct PolicyContext<'a> {
    pub actor_role: TeamRole,
    pub actor_user_id: Option<&'a str>,
    pub mutations_enabled_by_config: bool,
    pub mutations_locked_by_schema: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SanitizedInviteParams {
    pub role: String,
    pub seat_type: Option<String>,
}

pub fn build_capabilities(ctx: &PolicyContext<'_>) -> TeamMutationCapabilities {
    let base_allowed = ctx.mutations_enabled_by_config && !ctx.mutations_locked_by_schema;
    let is_owner = ctx.actor_role == TeamRole::AccountOwner;
    let is_admin = ctx.actor_role == TeamRole::AccountAdmin;
    let can_manage = base_allowed && (is_owner || is_admin);

    TeamMutationCapabilities {
        can_invite: can_manage,
        can_choose_invite_role: base_allowed && is_owner,
        can_choose_invite_seat: base_allowed && is_owner,
        can_resend_invite: can_manage,
        can_cancel_invite: can_manage,
        can_accept_requests: can_manage,
        can_change_role: base_allowed && is_owner,
        can_change_seat: can_manage,
        can_remove_member: can_manage,
        can_bulk_remove: can_manage,
        mutations_enabled_by_config: ctx.mutations_enabled_by_config,
        mutations_locked_by_schema: ctx.mutations_locked_by_schema,
    }
}

fn ensure_mutation_gates(ctx: &PolicyContext<'_>) -> Result<(), TeamError> {
    if !ctx.mutations_enabled_by_config {
        return Err(TeamError::new(
            TeamErrorCode::MutationsDisabled,
            "Thao tác thay đổi thành viên đang tạm tắt bởi cấu hình từ xa (remote-config).",
        ));
    }
    if ctx.mutations_locked_by_schema {
        return Err(TeamError::new(
            TeamErrorCode::MutationsLockedSchema,
            "Đã tự động khóa thao tác thay đổi trong phiên này do phản hồi từ OpenAI không khớp schema an toàn. Bạn vẫn có thể xem dữ liệu.",
        ));
    }
    Ok(())
}

pub fn validate_invite(
    ctx: &PolicyContext<'_>,
    requested_role: &str,
    requested_seat: Option<&str>,
) -> Result<SanitizedInviteParams, TeamError> {
    ensure_mutation_gates(ctx)?;
    match ctx.actor_role {
        TeamRole::AccountOwner => {
            let role = match requested_role.trim() {
                "account-admin" => "account-admin".to_string(),
                "standard-user" | "" => "standard-user".to_string(),
                other => {
                    return Err(TeamError::new(
                        TeamErrorCode::PolicyDenied,
                        format!("Vai trò mời không hợp lệ: {}", other),
                    ));
                }
            };
            let seat_type = match requested_seat.map(str::trim).filter(|v| !v.is_empty()) {
                None => Some("default".to_string()),
                Some("default") => Some("default".to_string()),
                Some("usage_based") => Some("usage_based".to_string()),
                Some(other) => {
                    return Err(TeamError::new(
                        TeamErrorCode::PolicyDenied,
                        format!(
                            "Chỉ hỗ trợ chọn ghế 'default' hoặc 'usage_based' trong ứng dụng (không hỗ trợ '{}').",
                            other
                        ),
                    ));
                }
            };
            Ok(SanitizedInviteParams { role, seat_type })
        }
        TeamRole::AccountAdmin => {
            // Admin may only invite standard-user without seat selection (default seat).
            Ok(SanitizedInviteParams {
                role: "standard-user".to_string(),
                seat_type: None,
            })
        }
        TeamRole::StandardUser | TeamRole::Unknown => Err(TeamError::new(
            TeamErrorCode::PolicyDenied,
            "Chỉ Owner hoặc Admin mới có quyền mời thành viên.",
        )),
    }
}

pub fn validate_invite_action(
    ctx: &PolicyContext<'_>,
    op: TeamOperation,
) -> Result<(), TeamError> {
    ensure_mutation_gates(ctx)?;
    match op {
        TeamOperation::ResendInvite
        | TeamOperation::CancelInvite
        | TeamOperation::AcceptRequest
        | TeamOperation::AcceptAllRequests => match ctx.actor_role {
            TeamRole::AccountOwner | TeamRole::AccountAdmin => Ok(()),
            _ => Err(TeamError::new(
                TeamErrorCode::PolicyDenied,
                "Chỉ Owner hoặc Admin mới có quyền thao tác lời mời/yêu cầu.",
            )),
        },
        _ => Err(TeamError::new(
            TeamErrorCode::PolicyDenied,
            "Thao tác không thuộc nhóm lời mời.",
        )),
    }
}

pub fn validate_accept_request_seat(
    ctx: &PolicyContext<'_>,
    requested_seat: Option<&str>,
) -> Result<String, TeamError> {
    validate_invite_action(ctx, TeamOperation::AcceptRequest)?;
    match ctx.actor_role {
        TeamRole::AccountOwner => match requested_seat.map(str::trim).filter(|v| !v.is_empty()) {
            None | Some("default") => Ok("default".to_string()),
            Some("usage_based") => Ok("usage_based".to_string()),
            Some(other) => Err(TeamError::new(
                TeamErrorCode::PolicyDenied,
                format!("Loại ghế '{}' không được phép chọn trong ứng dụng.", other),
            )),
        },
        TeamRole::AccountAdmin => Ok("default".to_string()),
        _ => Err(TeamError::new(
            TeamErrorCode::PolicyDenied,
            "Không đủ quyền duyệt yêu cầu tham gia.",
        )),
    }
}

pub fn validate_change_role(
    ctx: &PolicyContext<'_>,
    target: &TeamMember,
    new_role: &str,
    owner_count: u64,
) -> Result<String, TeamError> {
    ensure_mutation_gates(ctx)?;
    if ctx.actor_role != TeamRole::AccountOwner {
        return Err(TeamError::new(
            TeamErrorCode::PolicyDenied,
            "Chỉ Owner mới có quyền đổi vai trò thành viên.",
        ));
    }
    if target.is_scim_managed || target.is_tenant_managed {
        return Err(TeamError::new(
            TeamErrorCode::PolicyDenied,
            "Thành viên do SCIM/Tenant quản lý không thể sửa vai trò tại đây.",
        ));
    }
    let normalized = match new_role.trim() {
        "account-admin" => "account-admin",
        "standard-user" => "standard-user",
        other => {
            return Err(TeamError::new(
                TeamErrorCode::PolicyDenied,
                format!("Vai trò đích không hợp lệ: {}", other),
            ));
        }
    };
    let target_role = TeamRole::parse(&target.role);
    if target_role == TeamRole::AccountOwner && owner_count <= 1 {
        return Err(TeamError::new(
            TeamErrorCode::PolicyDenied,
            "Không thể hạ vai trò của Owner cuối cùng trong workspace.",
        ));
    }
    Ok(normalized.to_string())
}

pub fn validate_change_seat(
    ctx: &PolicyContext<'_>,
    target: &TeamMember,
    new_seat: &str,
) -> Result<String, TeamError> {
    ensure_mutation_gates(ctx)?;
    if target.is_scim_managed || target.is_tenant_managed {
        return Err(TeamError::new(
            TeamErrorCode::PolicyDenied,
            "Thành viên do SCIM/Tenant quản lý không thể đổi loại ghế tại đây.",
        ));
    }
    let target_role = TeamRole::parse(&target.role);
    match ctx.actor_role {
        TeamRole::AccountOwner => {}
        TeamRole::AccountAdmin => {
            if target_role.rank() >= ctx.actor_role.rank() {
                return Err(TeamError::new(
                    TeamErrorCode::PolicyDenied,
                    "Admin chỉ được đổi ghế cho thành viên có vai trò thấp hơn.",
                ));
            }
        }
        _ => {
            return Err(TeamError::new(
                TeamErrorCode::PolicyDenied,
                "Không đủ quyền đổi loại ghế.",
            ));
        }
    }
    match new_seat.trim() {
        "default" => Ok("default".to_string()),
        "usage_based" => Ok("usage_based".to_string()),
        other => Err(TeamError::new(
            TeamErrorCode::PolicyDenied,
            format!(
                "Chỉ hỗ trợ chuyển đổi giữa 'default' và 'usage_based' trong ứng dụng (không hỗ trợ '{}').",
                other
            ),
        )),
    }
}

pub fn validate_remove_member(
    ctx: &PolicyContext<'_>,
    target: &TeamMember,
    owner_count: u64,
) -> Result<(), TeamError> {
    ensure_mutation_gates(ctx)?;
    if ctx
        .actor_user_id
        .is_some_and(|actor_id| !actor_id.is_empty() && actor_id == target.id)
    {
        return Err(TeamError::new(
            TeamErrorCode::PolicyDenied,
            "Không thể tự gỡ chính tài khoản đang thao tác.",
        ));
    }
    if target.is_scim_managed || target.is_tenant_managed {
        return Err(TeamError::new(
            TeamErrorCode::PolicyDenied,
            "Thành viên do SCIM/Tenant quản lý không thể gỡ tại đây.",
        ));
    }
    let target_role = TeamRole::parse(&target.role);
    match ctx.actor_role {
        TeamRole::AccountOwner => {
            if target_role == TeamRole::AccountOwner && owner_count <= 1 {
                return Err(TeamError::new(
                    TeamErrorCode::PolicyDenied,
                    "Không thể gỡ Owner cuối cùng của workspace.",
                ));
            }
            Ok(())
        }
        TeamRole::AccountAdmin => {
            if target_role.rank() >= ctx.actor_role.rank() {
                return Err(TeamError::new(
                    TeamErrorCode::PolicyDenied,
                    "Admin chỉ có quyền gỡ thành viên có vai trò thấp hơn.",
                ));
            }
            Ok(())
        }
        _ => Err(TeamError::new(
            TeamErrorCode::PolicyDenied,
            "Không đủ quyền gỡ thành viên.",
        )),
    }
}

pub fn validate_bulk_remove(
    ctx: &PolicyContext<'_>,
    targets: &[TeamMember],
    owner_count: u64,
) -> Result<(), TeamError> {
    ensure_mutation_gates(ctx)?;
    if targets.is_empty() {
        return Err(TeamError::new(
            TeamErrorCode::BadRequest,
            "Danh sách thành viên cần gỡ đang trống.",
        ));
    }
    let mut owners_being_removed = 0u64;
    for target in targets {
        validate_remove_member(ctx, target, owner_count)?;
        if TeamRole::parse(&target.role) == TeamRole::AccountOwner {
            owners_being_removed += 1;
        }
    }
    if owners_being_removed > 0 && owner_count <= owners_being_removed {
        return Err(TeamError::new(
            TeamErrorCode::PolicyDenied,
            "Không thể gỡ toàn bộ Owner của workspace.",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn member(id: &str, role: &str, scim: bool) -> TeamMember {
        TeamMember {
            id: id.into(),
            email: format!("{id}@example.com"),
            role: role.into(),
            is_scim_managed: scim,
            ..Default::default()
        }
    }

    fn ctx(role: TeamRole) -> PolicyContext<'static> {
        PolicyContext {
            actor_role: role,
            actor_user_id: Some("user-self"),
            mutations_enabled_by_config: true,
            mutations_locked_by_schema: false,
        }
    }

    #[test]
    fn owner_admin_member_matrix_enforced() {
        let owner_ctx = ctx(TeamRole::AccountOwner);
        let admin_ctx = ctx(TeamRole::AccountAdmin);
        let std_ctx = ctx(TeamRole::StandardUser);

        let std_target = member("user-std", "standard-user", false);
        let admin_target = member("user-adm", "account-admin", false);
        let owner_target = member("user-own", "account-owner", false);
        let self_target = member("user-self", "account-owner", false);
        let scim_target = member("user-scim", "standard-user", true);

        // Invite
        let inv_owner = validate_invite(&owner_ctx, "account-admin", Some("usage_based")).unwrap();
        assert_eq!(inv_owner.role, "account-admin");
        assert_eq!(inv_owner.seat_type.as_deref(), Some("usage_based"));

        // Admin invite forced to standard-user + no seat_type
        let inv_admin = validate_invite(&admin_ctx, "account-admin", Some("usage_based")).unwrap();
        assert_eq!(inv_admin.role, "standard-user");
        assert_eq!(inv_admin.seat_type, None);

        assert!(validate_invite(&std_ctx, "standard-user", None).is_err());

        // Resend / Cancel / Accept
        for op in [
            TeamOperation::ResendInvite,
            TeamOperation::CancelInvite,
            TeamOperation::AcceptRequest,
            TeamOperation::AcceptAllRequests,
        ] {
            assert!(validate_invite_action(&owner_ctx, op).is_ok());
            assert!(validate_invite_action(&admin_ctx, op).is_ok());
            assert!(validate_invite_action(&std_ctx, op).is_err());
        }

        // ChangeRole: only Owner; not last owner; not SCIM
        assert!(validate_change_role(&owner_ctx, &std_target, "account-admin", 2).is_ok());
        assert!(validate_change_role(&admin_ctx, &std_target, "account-admin", 2).is_err());
        assert!(validate_change_role(&std_ctx, &std_target, "account-admin", 2).is_err());
        assert!(validate_change_role(&owner_ctx, &owner_target, "account-admin", 1).is_err());
        assert!(validate_change_role(&owner_ctx, &scim_target, "account-admin", 2).is_err());

        // ChangeSeat: default <-> usage_based only; Admin only for lower role
        assert!(validate_change_seat(&owner_ctx, &admin_target, "usage_based").is_ok());
        assert!(validate_change_seat(&owner_ctx, &std_target, "prolite").is_err());
        assert!(validate_change_seat(&admin_ctx, &std_target, "usage_based").is_ok());
        assert!(validate_change_seat(&admin_ctx, &admin_target, "usage_based").is_err());
        assert!(validate_change_seat(&std_ctx, &std_target, "usage_based").is_err());

        // RemoveMember: no self, no last owner, no SCIM, Admin only lower role
        assert!(validate_remove_member(&owner_ctx, &std_target, 1).is_ok());
        assert!(validate_remove_member(&owner_ctx, &admin_target, 1).is_ok());
        assert!(validate_remove_member(&owner_ctx, &self_target, 2).is_err());
        assert!(validate_remove_member(&owner_ctx, &owner_target, 1).is_err());
        assert!(validate_remove_member(&owner_ctx, &owner_target, 2).is_ok());
        assert!(validate_remove_member(&owner_ctx, &scim_target, 2).is_err());
        assert!(validate_remove_member(&admin_ctx, &std_target, 2).is_ok());
        assert!(validate_remove_member(&admin_ctx, &admin_target, 2).is_err());
        assert!(validate_remove_member(&std_ctx, &std_target, 2).is_err());

        // Kill-switch & schema lock block all mutations
        let mut disabled = owner_ctx.clone();
        disabled.mutations_enabled_by_config = false;
        assert!(validate_remove_member(&disabled, &std_target, 2).is_err());

        let mut locked = owner_ctx;
        locked.mutations_locked_by_schema = true;
        assert!(validate_remove_member(&locked, &std_target, 2).is_err());
    }
}

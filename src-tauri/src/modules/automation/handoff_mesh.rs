//! Bộ định tuyến xử lý các lệnh tự động hóa Handoff & MCP Mesh qua WebSocket (AMD+Pit — Tác giả: AMD+).

use serde_json::{json, Value};

use crate::modules::{
    automation_protocol::Operation,
    handoff_compressor::{self, CreateSnapshotRequest},
    handoff_mesh_store,
};

use super::{blocking, Failure};

pub(super) async fn execute(command: Operation) -> Result<Value, Failure> {
    match command {
        Operation::HandoffCheckPending {
            workspace_path,
            consumer_app,
        } => {
            let res = blocking(move || {
                handoff_mesh_store::check_pending_for_workspace(
                    &workspace_path,
                    consumer_app.as_deref(),
                )
            })
            .await?;
            Ok(json!(res))
        }
        Operation::HandoffGetSnapshot {
            snapshot_id,
            workspace_path,
        } => {
            let snapshot = blocking(move || {
                handoff_mesh_store::get_snapshot(snapshot_id.as_deref(), workspace_path.as_deref())
            })
            .await?;
            Ok(json!({ "snapshot": snapshot }))
        }
        Operation::HandoffCreateSnapshot {
            workspace_path,
            source_app,
            source_session_id,
            goal,
            summary,
            completed_work,
            next_steps,
            active_files,
            use_transcript_extractor,
        } => {
            let snapshot = blocking(move || {
                handoff_compressor::create_and_persist_snapshot(CreateSnapshotRequest {
                    workspace_path,
                    source_app,
                    source_session_id,
                    trigger_reason: "mcp_agent".to_string(),
                    source_context_tokens: 0,
                    source_context_limit: 0,
                    source_context_percent: 0.0,
                    goal,
                    summary,
                    completed_work,
                    next_steps,
                    active_files,
                    use_transcript_extractor,
                })
            })
            .await?;
            Ok(json!({ "snapshot": snapshot }))
        }
        Operation::HandoffClaimSnapshot {
            snapshot_id,
            consumer_app,
        } => {
            let snapshot = blocking(move || {
                handoff_mesh_store::claim_snapshot(&snapshot_id, &consumer_app)
            })
            .await?;
            Ok(json!({ "snapshot": snapshot }))
        }
        Operation::MeshRegisterAgent {
            workspace_path,
            app_kind,
            role,
            status,
            context_percent,
        } => {
            let (agent, peers, file_locks) = blocking(move || {
                handoff_mesh_store::register_agent(
                    &workspace_path,
                    &app_kind,
                    &role,
                    status.as_deref(),
                    context_percent,
                )
            })
            .await?;
            Ok(json!({
                "agent": agent,
                "peers": peers,
                "fileLocks": file_locks,
            }))
        }
        Operation::MeshPublishArtifact {
            workspace_path,
            author_app,
            kind,
            title,
            content,
            file_refs,
        } => {
            let artifact = blocking(move || {
                handoff_mesh_store::publish_artifact(
                    &workspace_path,
                    &author_app,
                    &kind,
                    &title,
                    &content,
                    file_refs,
                )
            })
            .await?;
            Ok(json!({ "artifact": artifact }))
        }
        Operation::MeshListArtifacts {
            workspace_path,
            kind,
            author_app,
            limit,
        } => {
            let artifacts = blocking(move || {
                handoff_mesh_store::list_artifacts(
                    Some(&workspace_path),
                    kind.as_deref(),
                    author_app.as_deref(),
                    limit.unwrap_or(20),
                )
            })
            .await?;
            Ok(json!({ "artifacts": artifacts }))
        }
        Operation::MeshGetArtifact { artifact_id } => {
            let artifact =
                blocking(move || handoff_mesh_store::get_artifact(&artifact_id)).await?;
            Ok(json!({ "artifact": artifact }))
        }
        Operation::MeshDelegateTask {
            workspace_path,
            from_app,
            target_app,
            title,
            instructions,
            artifact_ids,
            handoff_id,
            priority,
        } => {
            let task = blocking(move || {
                handoff_mesh_store::delegate_task(
                    &workspace_path,
                    &from_app,
                    &target_app,
                    &title,
                    &instructions,
                    artifact_ids,
                    handoff_id,
                    priority.as_deref(),
                )
            })
            .await?;
            Ok(json!({ "task": task }))
        }
        Operation::MeshPollTasks {
            workspace_path,
            target_app,
            status,
        } => {
            let tasks = blocking(move || {
                handoff_mesh_store::poll_tasks(
                    Some(&workspace_path),
                    target_app.as_deref(),
                    status.as_deref(),
                )
            })
            .await?;
            Ok(json!({ "tasks": tasks }))
        }
        Operation::MeshUpdateTask {
            task_id,
            agent_app,
            status,
            result_summary,
            modified_files,
        } => {
            let task = blocking(move || {
                handoff_mesh_store::update_task(
                    &task_id,
                    &agent_app,
                    &status,
                    result_summary.as_deref(),
                    modified_files,
                )
            })
            .await?;
            Ok(json!({ "task": task }))
        }
        Operation::MeshLockFiles {
            workspace_path,
            owner_app,
            owner_role,
            paths,
            ttl_minutes,
        } => {
            let result = blocking(move || {
                handoff_mesh_store::lock_files(
                    &workspace_path,
                    &owner_app,
                    &owner_role,
                    paths,
                    ttl_minutes,
                )
            })
            .await?;
            Ok(json!(result))
        }
        Operation::MeshReleaseFiles {
            workspace_path,
            owner_app,
            paths,
        } => {
            let released = blocking(move || {
                handoff_mesh_store::release_files(&workspace_path, &owner_app, paths)
            })
            .await?;
            Ok(json!({ "releasedCount": released }))
        }
        Operation::MeshSendNote {
            workspace_path,
            from_app,
            to_app,
            message,
            thread_id,
        } => {
            let note = blocking(move || {
                handoff_mesh_store::send_note(
                    &workspace_path,
                    &from_app,
                    &to_app,
                    &message,
                    thread_id.as_deref(),
                )
            })
            .await?;
            Ok(json!({ "note": note }))
        }
        Operation::MeshReadNotes {
            workspace_path,
            recipient_app,
            unread_only,
        } => {
            let notes = blocking(move || {
                handoff_mesh_store::read_notes(&workspace_path, &recipient_app, unread_only)
            })
            .await?;
            Ok(json!({ "notes": notes }))
        }
        _ => Err(Failure::new(
            "unsupported_operation",
            "common.automation.operationFailed",
        )),
    }
}

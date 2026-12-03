# config-write Specification

## Purpose
Let an admin credential apply a validated configuration change to the file the gateway loaded, only when the operator has opted in, only if the file is the one the editor read, and without ever leaving a partly written file, so the file stays the single store of configuration.

## ADDED Requirements

### Requirement: Writing is off unless the operator turned it on
`POST /admin/v1/config/write` SHALL refuse every request with 403 `config_writes_disabled` unless `[admin] allow_config_writes` is `true` in the configuration now serving, and a refused request SHALL read nothing from the file and change nothing. The caller SHALL be authenticated and hold the `config_write` scope before the body is read.

#### Scenario: The default
- **WHEN** the configuration has no `allow_config_writes` and a credential with `config_write` posts a valid request
- **THEN** the response is 403 `config_writes_disabled` and the file is byte-identical to before

#### Scenario: A credential without the scope
- **WHEN** a credential with `config` but not `config_write` posts to the endpoint
- **THEN** the response is 403 `admin_scope_required` naming `config_write`

### Requirement: A write is the same edits, checked the same way, against the fingerprint the editor read
The endpoint SHALL take the request body of `POST /admin/v1/config/patch` (a fingerprint and typed edits) and SHALL apply the same allowlist, edit rules and checks, including loading the result as a reload would and building the serving state. It SHALL write only when every check passes and the fingerprint in the request equals the fingerprint of the file's text now. A stale fingerprint SHALL be refused with 409 `stale_fingerprint` carrying the current one, and a result the loader rejects SHALL be refused with 422 `config_rejected`; neither SHALL change the file.

#### Scenario: A stale editor
- **WHEN** the file was changed after the caller read its fingerprint
- **THEN** the response is 409 `stale_fingerprint` with the current fingerprint and the file is unchanged

#### Scenario: A result the loader rejects
- **WHEN** an edit sets `max_request_tokens` to 0
- **THEN** the response is 422 `config_rejected`, the file is unchanged and nothing reloads

#### Scenario: A section the patch cannot touch
- **WHEN** an edit targets `admin`
- **THEN** the response is 400 `invalid_edit` naming the edit, so a write can never change who may write

### Requirement: The file is replaced atomically and only if it is still the one that was checked
A successful write SHALL put the edited text in a new file in the same directory, with the permissions of the file it replaces, SHALL flush it, SHALL confirm that the file on disk still has the fingerprint that was checked, and SHALL then replace the file in one step, so a reader sees either the old text or the new text and never a mixture. If the file changed after the check, nothing SHALL be replaced and the response SHALL be 409 `stale_fingerprint`. No temporary file SHALL remain after any outcome. When the configuration path is a symbolic link, the file it points to SHALL be replaced and the link kept.

#### Scenario: A write that succeeds
- **WHEN** a valid edit is written
- **THEN** the file contains the edited text, every line no edit touched is byte-identical, its permissions are unchanged, and the directory holds no other new file

#### Scenario: The file changes between the check and the replacement
- **WHEN** another process changes the file after the checks pass and before the replacement
- **THEN** the response is 409 `stale_fingerprint`, the other process's text is what remains, and no temporary file is left

#### Scenario: A symbolic link
- **WHEN** the configuration path is a link to a file in another directory
- **THEN** the target file is replaced and the path is still a link to it

### Requirement: A file that cannot be replaced is left alone and says why
When the file cannot be replaced (a read-only mount, a single file mounted into a container, a directory the gateway may not write, a full disk) the response SHALL be 409 `config_file_read_only` or 503 `config_file_unavailable` with the reason and no part of the file's text, and the file SHALL be unchanged. The patch endpoint SHALL keep working for such a file.

#### Scenario: A read-only directory
- **WHEN** the configuration file's directory is not writable and writes are enabled
- **THEN** the response is 409 `config_file_read_only`, the file is unchanged, and `POST /admin/v1/config/patch` still returns a diff for the same edits

### Requirement: A write is followed by a reload and reports how it went
After the replacement the gateway SHALL reload the configuration through the path a SIGHUP uses and the response SHALL state the file's new fingerprint, whether the reload applied it, and the reload's message. A write that changes nothing SHALL write nothing, SHALL NOT reload, and SHALL report `changed` false. Concurrent writes SHALL be served one at a time, so exactly one of two requests naming the same fingerprint succeeds.

#### Scenario: Applied
- **WHEN** a valid edit is written
- **THEN** the response is 200 with `changed` true, the new fingerprint, `reloaded` true, and `GET /admin/v1/config` shows the new fingerprint and the edited value

#### Scenario: Nothing to change
- **WHEN** the edits set values to what they already are
- **THEN** the response is 200 with `changed` false and `reloaded` false, the file's modification time is unchanged, and no reload is counted

#### Scenario: Two writers
- **WHEN** two requests with the same fingerprint and different edits arrive together
- **THEN** one is 200 and the other is 409 `stale_fingerprint`

### Requirement: A write is accounted for without recording what it wrote
Every attempt after authentication SHALL be logged with the admin id, the outcome and, when it ran, the fingerprints before and after, and SHALL be counted in `humpyard_config_writes_total` by a bounded outcome label. The log, the metric and every response SHALL NOT contain an edit's value, a line of the file, a key hash, a credential hash or a header value; the response's diff SHALL be masked as the patch endpoint's is.

#### Scenario: A secret in an edit
- **WHEN** an edit sets a provider header value and the write succeeds
- **THEN** the response's diff, the log and the metrics do not contain that value

## ADDED Requirements

### Requirement: The admin section may allow the gateway to write its own configuration file
The `[admin]` section MAY contain `allow_config_writes`, a boolean that defaults to `false`. When it is `true` the gateway SHALL accept `POST /admin/v1/config/write` from a credential with the `config_write` scope; when it is `false` or absent it SHALL NOT write its configuration file for any request. The setting SHALL be read from the configuration now serving, so a reload that sets it to `false` ends writes at once, and the configuration endpoints SHALL show it. `allow_config_writes = true` without any admin credential SHALL be refused, and no edit through the patch or write endpoints SHALL be able to change it.

#### Scenario: The default
- **WHEN** the configuration has an `[admin]` section without `allow_config_writes`
- **THEN** it loads, the setting is reported as `false`, and a write request is refused with 403 `config_writes_disabled`

#### Scenario: Writes enabled without credentials
- **WHEN** `allow_config_writes = true` and no admin credential is defined
- **THEN** the configuration is refused with a message naming the setting

#### Scenario: Switched off by a reload
- **WHEN** the file is changed to `allow_config_writes = false` and reloaded
- **THEN** the next write request is refused with 403 `config_writes_disabled`

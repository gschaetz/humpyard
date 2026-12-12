## ADDED Requirements

### Requirement: An override can be previewed before it is made
`POST /admin/v1/overrides/preview` SHALL accept the body `POST /admin/v1/overrides` accepts (with the reason optional and unused, since a preview is read before the reason is written), need only the `read` scope, store nothing and record nothing, and answer what the override would do. It SHALL validate the body as creating does (a known kind, a subject in the loaded configuration, a pin's route and a target that route lists and whose class it allows, and a duration within the gateway's bounds) and refuse a body creating would refuse with the same status and code. It SHALL apply the proposed override together with those already in force, using the same rule the request planner uses to take targets out of a route's plan, and SHALL answer, for each route the proposed override changes, the number of targets the route has before and after and which targets it removes, and SHALL name every route it would leave with no target. It SHALL state that it does not account for the capabilities, key ceilings and policy of an individual request.

#### Scenario: A drain that empties a route
- **WHEN** a route's only targets are all on provider `kilocode` and a `drain_provider` for `kilocode` is previewed
- **THEN** the answer names that route as left with no target, with its target count before and after

#### Scenario: A drain that leaves a route a target
- **WHEN** the previewed override removes some of a route's targets and others remain
- **THEN** the route is listed with its counts before and after and is not named as left with no target

#### Scenario: Overrides already in force are counted
- **WHEN** an override in force already removes one of a route's two targets and the previewed override removes the other
- **THEN** the route is named as left with no target

#### Scenario: A route it does not change
- **WHEN** the previewed override takes nothing out of a route
- **THEN** the route is not listed

#### Scenario: The same refusals as creating
- **WHEN** the body names a subject that is not in the loaded configuration, or a pin to a target the route does not list
- **THEN** the preview answers 400 with the same code creating answers, and when the gateway keeps no ledger it answers 409 `overrides_need_ledger` as creating does

#### Scenario: A preview changes nothing
- **WHEN** a preview is made
- **THEN** no override is stored, `humpyard_overrides_active` does not change, and nothing is audited

#### Scenario: The scope
- **WHEN** a credential without the `read` scope previews
- **THEN** it is refused as for every other admin read

/**
 * Shared JSDoc typedefs mirroring the backend DTOs (src/types.ts, §8).
 * This module has no runtime exports; other modules reference these types
 * with `import('../types.js').TaskDTO`-style JSDoc imports.
 */

/** @typedef {'days'|'weeks'|'months'|'years'} TimeUnit */
/** @typedef {'overdue'|'due_soon'|'todo'|'ok'|'pending'|'archived'} Status */

/**
 * @typedef {Object} TaskConsumableDTO
 * @property {string} item_id
 * @property {string} item_name
 * @property {number} qty_per_service
 */

/**
 * @typedef {Object} TaskDTO
 * @property {number} id
 * @property {string} slug
 * @property {string} name
 * @property {string|null} description
 * @property {string[]} tags
 * @property {number|null} runtime_interval
 * @property {number|null} time_interval
 * @property {TimeUnit|null} time_interval_unit
 * @property {string|null} runtime_path
 * @property {string|null} due_date
 * @property {number|null} runtime_warning_hours
 * @property {number|null} time_warning_days
 * @property {string|null} last_maintenance
 * @property {number|null} last_runtime
 * @property {number|null} current_runtime
 * @property {number|null} elapsed_runtime
 * @property {number|null} remaining_runtime
 * @property {number|null} due_runtime_at
 * @property {number|null} runtime_fraction
 * @property {Status|null} runtime_status
 * @property {number|null} elapsed_time_ms
 * @property {string|null} scheduled_due_date
 * @property {number|null} scheduled_remaining_ms
 * @property {number|null} scheduled_fraction
 * @property {Status|null} scheduled_status
 * @property {number|null} due_date_remaining_ms
 * @property {number|null} due_date_fraction
 * @property {Status|null} due_date_status
 * @property {number|null} remaining_time_ms
 * @property {number|null} time_fraction
 * @property {Status|null} time_status
 * @property {boolean} is_archived
 * @property {boolean} is_recurring false = one-off todo item
 * @property {number|null} equipment_id linked boat component (§5.9); null = none
 * @property {string|null} equipment_name resolved by the service layer
 * @property {string|null} equipment_slug resolved by the service layer
 * @property {Status} status
 * @property {number} status_rank
 * @property {number} urgency
 * @property {string} created_at
 * @property {string} updated_at
 * @property {TaskConsumableDTO[]} consumables
 */

/**
 * @typedef {Object} LogDTO
 * @property {number} id
 * @property {number|null} task_id null on standalone (non-task) entries
 * @property {string|null} title standalone entries' display name; null on task-linked entries
 * @property {string} maintenance_date
 * @property {number|null} runtime_hours
 * @property {string|null} notes
 * @property {string|null} logged_by
 * @property {string} created_at
 * @property {string|null} task_slug null on standalone entries
 * @property {string|null} task_name null on standalone entries — show `title` instead
 * @property {string[]} tags freeform tags on the entry
 * @property {number|null} equipment_id linked boat component (§5.9); null = none
 * @property {string|null} equipment_slug resolved by the service layer
 * @property {string|null} equipment_name resolved by the service layer
 * @property {string[]} [consumable_warnings]
 */

/**
 * @typedef {Object} TagDTO
 * @property {number} id
 * @property {string} name
 * @property {number} count
 */

/**
 * @typedef {Object} EquipmentDTO
 * @property {number} id
 * @property {string} slug
 * @property {string} name
 * @property {string|null} description markdown
 * @property {string|null} brand
 * @property {string|null} model
 * @property {string|null} serial_number
 * @property {string|null} purchase_date ISO date
 * @property {number|null} purchase_price
 * @property {string|null} warranty_until ISO date
 * @property {string[]} tags
 * @property {number} task_count linked tasks
 * @property {number} log_count linked log entries
 * @property {string} created_at
 * @property {string} updated_at
 */

/**
 * @typedef {Object} EquipmentInput
 * @property {string} [name]
 * @property {string} [slug]
 * @property {string|null} [description]
 * @property {string|null} [brand]
 * @property {string|null} [model]
 * @property {string|null} [serial_number]
 * @property {string|null} [purchase_date]
 * @property {number|null} [purchase_price]
 * @property {string|null} [warranty_until]
 * @property {string[]} [tags]
 */

/**
 * @template T
 * @typedef {Object} Page
 * @property {T[]} data
 * @property {number} total
 * @property {number} page
 * @property {number} pageSize
 */

/**
 * @typedef {Object} TaskInput
 * @property {string} [name]
 * @property {string} [slug]
 * @property {string|null} [description]
 * @property {number|null} [runtime_interval]
 * @property {number|null} [time_interval]
 * @property {TimeUnit|null} [time_interval_unit]
 * @property {string|null} [runtime_path]
 * @property {string|null} [due_date]
 * @property {number|null} [runtime_warning_hours]
 * @property {number|null} [time_warning_days]
 * @property {string[]} [tags]
 * @property {string|null} [last_maintenance]
 * @property {number|null} [last_runtime]
 * @property {boolean} [is_archived]
 * @property {boolean} [is_recurring] false = one-off todo item
 * @property {TaskConsumableDTO[]} [consumables]
 * @property {number|null} [equipment_id] links to a boat component (§5.9)
 */

/**
 * @typedef {Object} LogInput
 * @property {string} [maintenance_date]
 * @property {number|null} [runtime_hours]
 * @property {string|null} [notes]
 * @property {string|null} [title] standalone (non-task) entries only
 * @property {string[]} [tags] wholesale-replaces the entry's tags when present
 * @property {number|null} [equipment_id] links to a boat component (§5.9)
 * @property {boolean} [consume_stock]
 * @property {{ item_id: string, placements: { placement_id: string, quantity: number }[] }[]} [consumable_allocations]
 */

/**
 * Todoist sync state (§8.8).
 * @typedef {Object} TodoistStatus
 * @property {boolean} connected an API token is saved (never sent back)
 * @property {{ id: string, name: string }|null} project destination project
 * @property {number} pollIntervalMinutes
 * @property {string|null} lastSyncAt ISO timestamp
 * @property {string|null} lastError
 * @property {number} openTasks
 */

export {};

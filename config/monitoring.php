<?php
return [
 'probe_url'=>env('MONITORING_PROBE_URL'),
 'better_stack_token'=>env('BETTER_STACK_API_TOKEN'),
 'better_stack_monitor_id'=>env('BETTER_STACK_MONITOR_ID'),
 // Disk size of the database plan (Aiven Developer-1 = 8 GB). Set to 0 to hide the limit.
 'database_limit_mb'=>env('MONITORING_DATABASE_LIMIT_MB', 8000),
];

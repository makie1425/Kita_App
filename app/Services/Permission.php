<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/**
 * Module permissions per role. Defaults mirror the access the server enforced before this
 * table existed, so nothing changes until the Super Admin edits a switch.
 */
class Permission
{
    public const ROLES = ['admin', 'manager', 'cashier'];

    /** key => [label, [role => default allowed], enforced] */
    public const MODULES = [
        'checkout' => ['Checkout', ['cashier' => true, 'manager' => true], true],
        'refunds' => ['Refunds', ['cashier' => true, 'manager' => true], true],
        'item_requests' => ['Purchase Requests', ['admin' => true, 'manager' => true], true],
        'purchase_orders' => ['Purchase Orders', ['admin' => true, 'manager' => true], true],
        'receiving' => ['Receiving', ['manager' => true], true],
        'inventory_adjustments' => ['Inventory Adjustments', ['admin' => true, 'manager' => true], true],
        'promotions' => ['Promotions', ['admin' => true, 'manager' => true], true],
        'analytics' => ['Reports', ['admin' => true, 'manager' => true], true],
        'approvals' => ['Approvals', ['admin' => true], true],
        'manager_accounts' => ['Manager Accounts', ['admin' => true], true],
        'cashier_accounts' => ['Cashier Accounts', ['admin' => true, 'manager' => true], true],
    ];

    public static function normalizeRole(?string $role): string
    {
        $role = Str::of((string) $role)->lower()->replace(['-', ' '], '_')->toString();

        return $role === 'superadmin' ? 'super_admin' : $role;
    }

    /** Overrides visible to a scope: the general (all admins) rows first, then that workspace's own rows win. */
    private static function overrides(?int $workspaceId): array
    {
        if (! Schema::hasTable('role_permissions')) {
            return [];
        }
        $rows = DB::table('role_permissions')->where(fn ($q) => $q->whereNull('workspace_id')->when($workspaceId, fn ($q) => $q->orWhere('workspace_id', $workspaceId)))
            ->orderByRaw('workspace_id IS NOT NULL')->get();

        return $rows->mapWithKeys(fn ($row) => [$row->role.'|'.$row->module => (bool) $row->allowed])->all();
    }

    public static function applicable(string $module, string $role): bool
    {
        return array_key_exists($role, self::MODULES[$module][1] ?? []);
    }

    public static function allows(?string $role, string $module, ?int $workspaceId = null): bool
    {
        $role = self::normalizeRole($role);
        if ($role === 'super_admin' || ! isset(self::MODULES[$module])) {
            return true;
        }
        if (! self::applicable($module, $role)) {
            return false;
        }

        return self::overrides($workspaceId)[$role.'|'.$module] ?? self::MODULES[$module][1][$role];
    }

    public static function matrix(?int $workspaceId = null): array
    {
        $overrides = self::overrides($workspaceId);

        return collect(self::MODULES)->map(function ($definition, $key) use ($overrides, $workspaceId) {
            [$label, $defaults, $enforced] = $definition;
            $cells = [];
            foreach (self::ROLES as $role) {
                $applicable = array_key_exists($role, $defaults);
                $cells[$role] = [
                    'applicable' => $applicable,
                    'allowed' => $applicable && ($overrides[$role.'|'.$key] ?? $defaults[$role]),
                    'editable' => $applicable && $enforced,
                ];
            }

            return ['key' => $key, 'label' => $label, 'enforced' => $enforced, 'cells' => $cells, 'blockers' => self::blockersFor($key, $workspaceId)];
        })->values()->all();
    }

    /** Reasons a role's access cannot be switched off right now. Keyed by role. */
    private static function blockersFor(string $module, ?int $workspaceId): array
    {
        $out = [];
        foreach (self::ROLES as $role) {
            if (self::MODULES[$module][2] && self::applicable($module, $role) && self::allows($role, $module, $workspaceId)) {
                $out[$role] = self::blockers($role, $module, $workspaceId);
            }
        }

        return $out;
    }

    public static function blockers(string $role, string $module, ?int $workspaceId = null): array
    {
        $reasons = [];
        $label = self::MODULES[$module][0];
        $others = array_filter(self::ROLES, fn ($other) => $other !== $role && self::applicable($module, $other) && self::allows($other, $module, $workspaceId));
        if ($module === 'promotions') {
            $active = DB::table('promotions')->whereNull('endedAt')->where('endDate', '>=', now()->toDateString())->when($workspaceId, fn ($q) => $q->where('workspace_id', $workspaceId))->count();
            if ($active > 0) {
                $reasons[] = ($active === 1 ? 'There is 1 active or scheduled promotion.' : 'There are '.$active.' active or scheduled promotions.').' End them first.';
            }
        }
        $scope = fn ($q) => $q->when($workspaceId, fn ($q) => $q->where('workspace_id', $workspaceId));
        $count = fn (string $table, array $statuses, bool $not = false) => $scope(DB::table($table))->{$not ? 'whereNotIn' : 'whereIn'}('status', $statuses)->count();
        $plural = fn (int $n, string $one, string $many) => $n === 1 ? 'There is 1 '.$one.'.' : 'There are '.$n.' '.$many.'.';
        if ($module === 'item_requests' && ($n = $count('item_requests', ['Pending', 'Pending Approval', 'Proceed to Purchase'])) > 0) {
            $reasons[] = $plural($n, 'item request waiting for approval', 'item requests waiting for approval').' Approve or decline them first.';
        }
        if ($module === 'purchase_orders' && ($n = $count('purchase_orders', ['Fully Received', 'Cancelled', 'Completed', 'Received with Discrepancy', 'Rejected', 'Declined'], true)) > 0) {
            $reasons[] = $plural($n, 'purchase order still open', 'purchase orders still open').' Complete or cancel them first.';
        }
        if ($module === 'receiving' && ($n = $count('purchase_orders', ['Approved / Waiting for Delivery', 'Partially Received'])) > 0) {
            $reasons[] = $plural($n, 'purchase order waiting for delivery', 'purchase orders waiting for delivery').' Receive or cancel them first.';
        }
        if ($module === 'inventory_adjustments' && ($n = $count('adjustments', ['Pending Admin Approval'])) > 0) {
            $reasons[] = $plural($n, 'inventory adjustment waiting for approval', 'inventory adjustments waiting for approval').' Approve or reject them first.';
        }
        if ($module === 'checkout') {
            $shifts = $scope(DB::table('cashier_shifts'))->whereNull('closed_at')->where('cashier_role', $role)->count();
            $pending = $count('transactions', ['Pending Payment', 'Pending', 'Processing']);
            if ($shifts > 0) {
                $reasons[] = $plural($shifts, 'open '.$role.' shift', 'open '.$role.' shifts').' Close them first.';
            }
            if ($pending > 0) {
                $reasons[] = $plural($pending, 'sale still waiting for payment', 'sales still waiting for payment').' Finish or cancel them first.';
            }
        }
        if ($module === 'approvals') {
            $budget = $count('purchase_budget_requests', ['Pending']);
            $receipts = $count('stock_receipts', ['Pending Approval']);
            if ($budget + $receipts > 0) {
                $reasons[] = $plural($budget + $receipts, 'approval still waiting (budget requests and stock receipts)', 'approvals still waiting (budget requests and stock receipts)').' Review them first.';
            }
        }
        if (in_array($module, ['manager_accounts', 'cashier_accounts'], true) && ! $others) {
            $reasons[] = 'No other role can manage '.Str::lower(Str::before($label, ' Accounts')).' accounts. At least one role must keep this access.';
        }

        return $reasons;
    }
}

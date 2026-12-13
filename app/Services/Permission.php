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
        'checkout' => ['Checkout', ['cashier' => true, 'manager' => true], false],
        'refunds' => ['Refunds', ['cashier' => true, 'manager' => true], false],
        'item_requests' => ['Item Requests', ['admin' => true, 'manager' => true], false],
        'purchase_orders' => ['Purchase Orders', ['admin' => true, 'manager' => true], false],
        'receiving' => ['Receiving', ['manager' => true], false],
        'inventory_adjustments' => ['Inventory Adjustments', ['admin' => true, 'manager' => true], false],
        'promotions' => ['Promotions', ['admin' => true, 'manager' => true], true],
        'analytics' => ['Analytics', ['admin' => true, 'manager' => true], false],
        'approvals' => ['Approvals', ['admin' => true], false],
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
        if (in_array($module, ['manager_accounts', 'cashier_accounts'], true) && ! $others) {
            $reasons[] = 'No other role can manage '.Str::lower(Str::before($label, ' Accounts')).' accounts. At least one role must keep this access.';
        }

        return $reasons;
    }
}

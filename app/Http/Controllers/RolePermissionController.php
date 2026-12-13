<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Services\Permission;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class RolePermissionController extends Controller
{
    private function admins(): array
    {
        $workspaces = DB::table('workspaces')->pluck('name', 'id');

        return User::query()->whereIn('role', ['admin', 'Admin'])->whereNotNull('workspace_id')->orderBy('name')->get(['id', 'name', 'email', 'workspace_id'])
            ->map(fn ($admin) => ['id' => $admin->id, 'name' => $admin->name, 'email' => $admin->email, 'workspace_id' => (int) $admin->workspace_id, 'workspace' => $workspaces[$admin->workspace_id] ?? 'Workspace '.$admin->workspace_id])->all();
    }

    private function scope(Request $request): ?int
    {
        $id = $request->input('workspace_id');
        if ($id === null || $id === '' || $id === 'all') {
            return null;
        }
        abort_unless(collect($this->admins())->contains('workspace_id', (int) $id), 422, 'Choose an admin from the list.');

        return (int) $id;
    }

    public function index(Request $request): JsonResponse
    {
        $scope = $this->scope($request);

        return response()->json(['roles' => Permission::ROLES, 'admins' => $this->admins(), 'workspace_id' => $scope, 'modules' => Permission::matrix($scope)]);
    }

    public function update(Request $request): JsonResponse
    {
        $data = $request->validate([
            'role' => ['required', Rule::in(Permission::ROLES)],
            'module' => ['required', Rule::in(array_keys(Permission::MODULES))],
            'allowed' => ['required', 'boolean'],
        ]);
        $scope = $this->scope($request);
        [$label, , $enforced] = Permission::MODULES[$data['module']];
        abort_unless($enforced, 422, $label.' permissions are not connected yet and cannot be changed.');
        abort_unless(Permission::applicable($data['module'], $data['role']), 422, ucfirst($data['role']).' does not use '.$label.'.');
        $who = $scope ? (collect($this->admins())->firstWhere('workspace_id', $scope)['name'] ?? 'admin')."'s workspace" : 'all admins';
        if (! $data['allowed']) {
            $reasons = Permission::blockers($data['role'], $data['module'], $scope);
            if ($reasons) {
                return response()->json(['message' => 'Cannot turn off '.$label.' for '.ucfirst($data['role']).' ('.$who.'). '.implode(' ', $reasons), 'subject' => $label.' for '.ucfirst($data['role']).' ('.$who.')', 'blockers' => $reasons], 422);
            }
        }
        $actor = $request->user();
        DB::transaction(function () use ($data, $actor, $scope, $who) {
            DB::table('role_permissions')->updateOrInsert(['workspace_id' => $scope, 'role' => $data['role'], 'module' => $data['module']], ['allowed' => $data['allowed'], 'updated_by' => $actor->name, 'updated_at' => now(), 'created_at' => now()]);
            DB::table('audit_logs')->insert(['ts' => now(), 'user' => $actor->name, 'action' => ($data['allowed'] ? 'Turned ON ' : 'Turned OFF ').Permission::MODULES[$data['module']][0].' for '.ucfirst($data['role']).' ('.$who.')', 'record' => 'Role permission', 'workspace_id' => $actor->workspace_id]);
        });

        return response()->json(['message' => $label.' is now '.($data['allowed'] ? 'on' : 'off').' for '.ucfirst($data['role']).' ('.$who.').', 'modules' => Permission::matrix($scope)]);
    }
}

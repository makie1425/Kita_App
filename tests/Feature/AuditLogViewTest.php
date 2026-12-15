<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\UsesWorkspaceFixtures;
use Tests\TestCase;

class AuditLogViewTest extends TestCase
{
    use RefreshDatabase, UsesWorkspaceFixtures;

    private function log(string $user, string $action, string $record = '', string $ts = '2026-12-10 08:00:00'): void
    {
        DB::table('audit_logs')->insert(['workspace_id' => $this->fixtureWorkspace,'ts' => $ts, 'user' => $user, 'action' => $action, 'record' => $record, 'beforeValue' => null, 'afterValue' => 'x']);
    }

    public function test_manager_sees_cashiers_and_admin_sees_managers_and_cashiers(): void
    {
        $manager = User::factory()->create(['role' => 'manager', 'name' => 'Mike Manager']);
        $this->assignWorkspace($manager);
        $cashier = $this->assignMember(User::factory()->create(['role' => 'cashier', 'name' => 'Cora Cashier']));
        $admin = $this->assignMember(User::factory()->create(['role' => 'admin', 'name' => 'Ana Admin']));
        $this->log('Cora Cashier', 'Checkout', 'R-1');
        $this->log('Mike Manager', 'Approved refund', 'R-2', '2026-12-11 09:00:00');
        $this->log('Ana Admin', 'Changed setting', 'R-3');

        $managerView = $this->actingAs($manager)->getJson('/api/audit-logs')->assertOk()->json('events');
        $this->assertSame(['Cora Cashier'], collect($managerView)->pluck('user')->unique()->values()->all());
        $this->assertSame(['user', 'ts', 'activity'], array_keys($managerView[0]));
        $this->assertSame('Checkout — R-1', $managerView[0]['activity']);

        $adminView = $this->actingAs($admin)->getJson('/api/audit-logs')->assertOk()->json('events');
        $this->assertEqualsCanonicalizing(['Cora Cashier', 'Mike Manager'], collect($adminView)->pluck('user')->all());
        $this->assertSame('Mike Manager', $adminView[0]['user'], 'Newest first');

        $this->actingAs($admin)->getJson('/api/audit-logs?from=2026-12-11&to=2026-12-11')->assertOk()->assertJsonCount(1, 'events');
        $this->actingAs($cashier)->getJson('/api/audit-logs')->assertForbidden();
    }
}

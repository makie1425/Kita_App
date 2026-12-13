<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class RolePermissionTest extends TestCase
{
    use RefreshDatabase;
    use \Tests\Concerns\UsesWorkspaceFixtures;

    private User $super;

    protected function setUp(): void
    {
        parent::setUp();
        $this->super = User::factory()->create(['role' => 'superadmin', 'status' => 'Active']);
    }

    private function set(string $role, string $module, bool $allowed)
    {
        return $this->actingAs($this->super)->patchJson('/api/role-permissions', compact('role', 'module', 'allowed'));
    }

    private function actor(string $role): User
    {
        $user = User::factory()->create(['role' => $role, 'status' => 'Active']);
        $this->assignWorkspace($user);

        return $user;
    }

    public function test_matrix_defaults_match_existing_access_and_only_super_admin_reads_it(): void
    {
        $modules = collect($this->actingAs($this->super)->getJson('/api/role-permissions')->assertOk()->json('modules'))->keyBy('key');
        $this->assertTrue($modules['promotions']['cells']['admin']['allowed']);
        $this->assertTrue($modules['promotions']['cells']['manager']['allowed']);
        $this->assertFalse($modules['promotions']['cells']['cashier']['applicable']);
        $this->assertTrue($modules['cashier_accounts']['cells']['manager']['editable']);
        $this->assertTrue($modules['checkout']['cells']['cashier']['editable']);
        $this->actingAs($this->actor('admin'))->getJson('/api/role-permissions')->assertForbidden();
        $this->actingAs($this->actor('manager'))->patchJson('/api/role-permissions', ['role' => 'manager', 'module' => 'promotions', 'allowed' => false])->assertForbidden();
    }

    public function test_switching_off_cashier_accounts_for_managers_is_enforced_and_audited(): void
    {
        $manager = $this->actor('manager');
        $admin = $this->actor('admin');
        $this->actingAs($manager)->getJson('/api/accounts')->assertOk();

        $this->set('manager', 'cashier_accounts', false)->assertOk()->assertJsonPath('message', 'Cashier Accounts is now off for Manager (all admins).');
        $this->actingAs($manager)->getJson('/api/accounts')->assertForbidden();
        $this->actingAs($manager)->postJson('/api/accounts', ['role' => 'cashier'])->assertForbidden();
        $this->actingAs($admin)->getJson('/api/accounts')->assertOk();
        $this->assertDatabaseHas('audit_logs', ['action' => 'Turned OFF Cashier Accounts for Manager (all admins)']);

        $this->set('manager', 'cashier_accounts', true)->assertOk();
        $this->actingAs($manager)->getJson('/api/accounts')->assertOk();
    }

    public function test_last_role_with_account_management_cannot_be_switched_off(): void
    {
        $this->set('admin', 'manager_accounts', false)->assertUnprocessable()->assertJsonPath('blockers.0', 'No other role can manage manager accounts. At least one role must keep this access.');
        $this->set('manager', 'cashier_accounts', false)->assertOk();
        $this->set('admin', 'cashier_accounts', false)->assertUnprocessable()->assertJsonStructure(['message', 'blockers']);
    }

    public function test_promotions_cannot_be_switched_off_while_a_promotion_is_active(): void
    {
        $manager = $this->actor('manager');
        $this->insertFixture('promotions', ['id' => 1, 'name' => 'Active sale', 'type' => 'Seasonal', 'discountPct' => 10, 'startDate' => now()->subDay()->toDateString(), 'endDate' => now()->addWeek()->toDateString()]);

        $response = $this->set('manager', 'promotions', false)->assertUnprocessable();
        $this->assertStringContainsString('There is 1 active or scheduled promotion.', $response->json('message'));
        $this->actingAs($manager)->postJson('/api/promotions/1/end')->assertOk();

        $this->set('manager', 'promotions', false)->assertOk();
        $this->actingAs($manager)->postJson('/api/promotions', [])->assertForbidden();
        $this->actingAs($this->actor('admin'))->postJson('/api/promotions', [])->assertUnprocessable();
    }

    public function test_switches_can_target_one_admin_without_affecting_others(): void
    {
        $organization = DB::table('organizations')->insertGetId(['name' => 'Org']);
        $first = DB::table('workspaces')->insertGetId(['organization_id' => $organization, 'name' => 'Store One']);
        $second = DB::table('workspaces')->insertGetId(['organization_id' => $organization, 'name' => 'Store Two']);
        User::factory()->create(['role' => 'admin', 'status' => 'Active', 'name' => 'Admin One', 'workspace_id' => $first]);
        User::factory()->create(['role' => 'admin', 'status' => 'Active', 'name' => 'Admin Two', 'workspace_id' => $second]);
        $managerOne = User::factory()->create(['role' => 'manager', 'status' => 'Active', 'workspace_id' => $first]);
        $managerTwo = User::factory()->create(['role' => 'manager', 'status' => 'Active', 'workspace_id' => $second]);
        DB::table('promotions')->insert(['id' => 1, 'name' => 'Store Two sale', 'type' => 'Seasonal', 'discountPct' => 10, 'startDate' => now()->toDateString(), 'endDate' => now()->addWeek()->toDateString(), 'workspace_id' => $second]);

        $list = $this->actingAs($this->super)->getJson('/api/role-permissions?workspace_id='.$first)->assertOk();
        $this->assertSame(['Admin One', 'Admin Two'], array_column($list->json('admins'), 'name'));
        $this->assertSame($first, $list->json('workspace_id'));

        $this->actingAs($this->super)->patchJson('/api/role-permissions', ['workspace_id' => $first, 'role' => 'manager', 'module' => 'promotions', 'allowed' => false])->assertOk();
        $this->actingAs($managerOne)->postJson('/api/promotions', [])->assertForbidden();
        $this->actingAs($managerTwo)->postJson('/api/promotions', [])->assertUnprocessable();
        $this->assertDatabaseHas('audit_logs', ['action' => "Turned OFF Promotions for Manager (Admin One's workspace)"]);

        $this->actingAs($this->super)->patchJson('/api/role-permissions', ['workspace_id' => $second, 'role' => 'manager', 'module' => 'promotions', 'allowed' => false])
            ->assertUnprocessable()->assertJsonPath('blockers.0', 'There is 1 active or scheduled promotion. End them first.');
        $this->actingAs($this->super)->patchJson('/api/role-permissions', ['workspace_id' => 999, 'role' => 'manager', 'module' => 'promotions', 'allowed' => false])->assertUnprocessable();

        $this->actingAs($this->super)->patchJson('/api/role-permissions', ['role' => 'manager', 'module' => 'cashier_accounts', 'allowed' => false])->assertOk();
        $modules = collect($this->actingAs($this->super)->getJson('/api/role-permissions?workspace_id='.$second)->json('modules'))->keyBy('key');
        $this->assertFalse($modules['cashier_accounts']['cells']['manager']['allowed']);
        $this->assertTrue($modules['promotions']['cells']['manager']['allowed']);
    }

    public function test_purchasing_switches_are_enforced_and_blocked_by_open_work(): void
    {
        $manager = $this->actor('manager');
        $workspace = $manager->workspace_id;
        $this->set('manager', 'receiving', false)->assertOk();
        $this->actingAs($manager)->postJson('/api/receiving-deliveries', [])->assertForbidden();
        $this->set('manager', 'receiving', true)->assertOk();

        $this->set('manager', 'inventory_adjustments', false)->assertOk();
        $this->actingAs($manager)->postJson('/api/inventory/adjustments', [])->assertForbidden();
        $this->set('manager', 'inventory_adjustments', true)->assertOk();

        DB::table('adjustments')->insert(['id' => 'ADJ-T1', 'productId' => 1, 'qtyChange' => 1, 'reason' => 'x', 'status' => 'Pending Admin Approval', 'date' => now()->toDateString(), 'workspace_id' => $workspace]);
        $this->set('manager', 'inventory_adjustments', false)->assertUnprocessable()
            ->assertJsonPath('blockers.0', 'There is 1 inventory adjustment waiting for approval. Approve or reject them first.');

        DB::table('item_requests')->insert(['id' => 'REQ-T1', 'category' => 'Food', 'status' => 'Pending Approval', 'dateRequested' => now()->toDateString(), 'workspace_id' => $workspace]);
        $this->set('admin', 'item_requests', false)->assertUnprocessable();

        $this->assertSame('Purchase Requests', collect($this->actingAs($this->super)->getJson('/api/role-permissions')->json('modules'))->firstWhere('key', 'item_requests')['label']);
    }

    public function test_checkout_refunds_reports_and_approvals_are_enforced(): void
    {
        $cashier = $this->actor('cashier');
        $manager = $this->actor('manager');
        $admin = $this->actor('admin');
        $this->set('cashier', 'checkout', false)->assertOk();
        $this->actingAs($cashier)->postJson('/api/transactions', [])->assertForbidden();
        $this->set('cashier', 'refunds', false)->assertOk();
        $this->actingAs($cashier)->patchJson('/api/transactions/x', [])->assertForbidden();
        $this->set('manager', 'analytics', false)->assertOk();
        $this->actingAs($manager)->getJson('/reports/data')->assertForbidden();
        $this->set('admin', 'approvals', false)->assertOk();
        $this->actingAs($admin)->patchJson('/api/stock-receipts/x/review', [])->assertForbidden();
        $this->set('admin', 'approvals', true)->assertOk();

        $this->set('cashier', 'checkout', true)->assertOk();
        DB::table('cashier_shifts')->insert(['workspace_id' => $cashier->workspace_id, 'cashier_id' => $cashier->id, 'cashier_role' => 'cashier', 'cashier_name' => 'C', 'opening_cash' => 0, 'opened_at' => now()]);
        $this->set('cashier', 'checkout', false)->assertUnprocessable()->assertJsonPath('blockers.0', 'There is 1 open cashier shift. Close them first.');
        DB::table('purchase_budget_requests')->insert(['poId' => 'PO-1', 'requestKey' => 'k', 'version' => 1, 'amount' => 1, 'reason' => 'x', 'status' => 'Pending', 'requestedBy' => 1, 'workspace_id' => $admin->workspace_id]);
        $this->set('admin', 'approvals', false)->assertUnprocessable();
    }

    public function test_inapplicable_switches_are_rejected(): void
    {
        $this->set('cashier', 'promotions', true)->assertUnprocessable();
        $this->set('owner', 'promotions', false)->assertUnprocessable();
    }
}

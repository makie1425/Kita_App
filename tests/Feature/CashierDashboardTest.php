<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class CashierDashboardTest extends TestCase
{
    use RefreshDatabase;
    use \Tests\Concerns\UsesWorkspaceFixtures;

    private User $cashier;

    protected function setUp(): void
    {
        parent::setUp();
        $manager = User::factory()->create(['role' => 'manager']);
        $this->assignWorkspace($manager);
        $this->cashier = $this->assignMember(User::factory()->create(['role' => 'cashier']));
        $this->actingAs($this->cashier);
    }

    private function sale(string $uuid, int $cashierId, float $total, string $status = 'Paid', float $refunded = 0, ?string $date = null, int $qty = 2): void
    {
        $this->insertFixture('transactions', ['uuid' => $uuid, 'status' => $status, 'cashier' => 'x', 'cashierId' => $cashierId, 'cashierRole' => 'cashier', 'date' => $date ?? now()->toDateString(), 'total' => $total, 'refundedAmount' => $refunded, 'paymentMode' => 'Cash']);
        $this->insertFixture('transaction_lines', ['transaction_uuid' => $uuid, 'productId' => 1, 'name' => 'Item', 'unit' => 'Piece', 'qty' => $qty, 'unitPrice' => $total / $qty, 'lineTotal' => $total, 'refundedQty' => 0, 'created_at' => now()->setTime(9, 15), 'updated_at' => now()]);
    }

    public function test_reports_only_todays_sales_for_the_signed_in_cashier(): void
    {
        $other = User::factory()->create(['role' => 'cashier']);
        $this->sale('T-1', $this->cashier->id, 100);
        $this->sale('T-2', $this->cashier->id, 50, 'Partially Refunded', 10);
        $this->sale('T-3', $this->cashier->id, 80, 'Closed');
        $this->sale('T-4', $this->cashier->id, 70, 'Paid', 0, now()->subDay()->toDateString());
        $this->sale('T-5', $other->id, 999);

        $json = $this->getJson('/api/cashier-dashboard')->assertOk()->json();

        $this->assertSame(2, $json['sales']['count']);
        $this->assertEquals(140.0, $json['sales']['revenue']);
        $this->assertSame(4, $json['sales']['units']);
        $this->assertCount(24, $json['sales']['series']);
        $this->assertEquals(140.0, $json['sales']['series'][9]['value']);
    }

    public function test_counts_todays_voids_and_shows_the_open_drawer_balance(): void
    {
        $this->sale('T-3', $this->cashier->id, 80, 'Closed');
        DB::table('transaction_approvals')->insert(['transaction_uuid' => 'T-3', 'manager_id' => $this->fixtureManager->id, 'requested_by' => $this->cashier->id, 'action' => 'void', 'reason' => 'Wrong item', 'created_at' => now(), 'updated_at' => now(), 'workspace_id' => $this->fixtureWorkspace]);

        $none = $this->getJson('/api/cashier-dashboard')->assertOk()->json();
        $this->assertSame(1, $none['voids']['count']);
        $this->assertEquals(80.0, $none['voids']['amount']);
        $this->assertSame('Wrong item', $none['voids']['recent'][0]['reason']);
        $this->assertFalse($none['cash']['open']);
        $this->assertNull($none['cash']['remaining']);

        $this->postJson('/api/cashier-shifts', ['openingCash' => 500] + $this->shiftApproval())->assertSuccessful();
        $open = $this->getJson('/api/cashier-dashboard')->json();
        $this->assertTrue($open['cash']['open']);
        $this->assertEquals(500.0, $open['cash']['remaining']);
    }

    public function test_weekly_monthly_and_yearly_periods_cover_the_whole_range(): void
    {
        $this->sale('W-1', $this->cashier->id, 100, 'Paid', 0, '2026-12-14');
        $this->sale('W-2', $this->cashier->id, 40, 'Paid', 0, '2026-12-20');
        $this->sale('W-3', $this->cashier->id, 25, 'Paid', 0, '2026-12-21');
        $this->sale('W-4', $this->cashier->id, 10, 'Paid', 0, '2026-03-05');

        $week = $this->getJson('/api/cashier-dashboard?period=weekly&date=2026-12-17')->assertOk()->json();
        $this->assertSame(2, $week['sales']['count']);
        $this->assertEquals(140.0, $week['sales']['revenue']);
        $this->assertCount(7, $week['sales']['series']);
        $this->assertSame('2026-12-14 to 2026-12-20', $week['range']);

        $month = $this->getJson('/api/cashier-dashboard?period=monthly&date=2026-12-17')->json();
        $this->assertSame(3, $month['sales']['count']);
        $this->assertCount(31, $month['sales']['series']);

        $year = $this->getJson('/api/cashier-dashboard?period=yearly&date=2026-06-01')->json();
        $this->assertSame(4, $year['sales']['count']);
        $this->assertCount(12, $year['sales']['series']);
        $this->assertEquals(10.0, $year['sales']['series'][2]['value']);

        $this->getJson('/api/cashier-dashboard?period=hourly')->assertStatus(422);
    }

    public function test_transaction_list_carries_the_refund_reason(): void
    {
        $this->sale('R-1', $this->cashier->id, 66, 'Refunded', 66);
        $this->sale('R-2', $this->cashier->id, 20, 'Paid');
        DB::table('transaction_approvals')->insert(['transaction_uuid' => 'R-1', 'manager_id' => $this->fixtureManager->id, 'requested_by' => $this->cashier->id, 'action' => 'refund', 'reason' => 'Expired', 'created_at' => now(), 'updated_at' => now(), 'workspace_id' => $this->fixtureWorkspace]);

        $rows = collect($this->getJson('/api/kita-data')->assertOk()->json('TRANSACTIONS'))->keyBy('uuid');
        $this->assertSame('Expired', $rows['R-1']['refundReason']);
        $this->assertNull($rows['R-2']['refundReason']);
    }

    public function test_admin_cannot_open_the_cashier_dashboard(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'admin']));
        $this->getJson('/api/cashier-dashboard')->assertForbidden();
    }
}

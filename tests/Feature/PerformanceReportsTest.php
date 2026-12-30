<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class PerformanceReportsTest extends TestCase
{
    use RefreshDatabase;
    use \Tests\Concerns\UsesWorkspaceFixtures;

    private User $manager;
    private User $cashier;

    protected function setUp(): void
    {
        parent::setUp();
        // These fixtures are dated in December 2026 and reports stop at the current date.
        $this->travelTo(\Carbon\Carbon::parse('2026-12-31 12:00:00', 'Asia/Manila'));
        $this->manager = User::factory()->create(['role' => 'manager', 'name' => 'Mia Manager']);
        $this->cashier = User::factory()->create(['role' => 'cashier', 'name' => 'Cora Cashier']);
        $this->assignWorkspace($this->manager, $this->cashier);
        $sale = fn (string $uuid, string $date, float $total, string $status = 'Completed', float $refunded = 0) => $this->insertFixture('transactions', [
            'uuid' => $uuid, 'date' => $date, 'status' => $status, 'total' => $total, 'refundedAmount' => $refunded, 'cashierId' => $this->cashier->id, 'cashierRole' => 'cashier', 'cashier' => 'Cora Cashier']);
        $sale('A', '2026-12-01 09:00:00', 100);
        $sale('B', '2026-12-02 09:00:00', 50, 'Partially Refunded', 10);
        $sale('V', '2026-12-02 10:00:00', 70, 'Closed');
        $sale('X', '2026-12-02 11:00:00', 999, 'Cancelled');
        $sale('OLD', '2026-11-01 09:00:00', 500);
        $approval = fn (string $uuid, string $action, string $at) => $this->insertFixture('transaction_approvals', [
            'transaction_uuid' => $uuid, 'manager_id' => $this->manager->id, 'requested_by' => $this->cashier->id, 'action' => $action, 'reason' => 'Test', 'created_at' => $at]);
        $approval('V', 'void', '2026-12-02 10:30:00');
        $approval('B', 'refund', '2026-12-02 12:00:00');
        $this->insertFixture('cashier_shifts', ['cashier_id' => $this->cashier->id, 'cashier_role' => 'cashier', 'cashier_name' => 'Cora Cashier', 'opening_cash' => 100,
            'opened_at' => '2026-12-01 08:00:00', 'closed_at' => '2026-12-01 18:00:00', 'expected_cash' => 200, 'counted_cash' => 195]);
        $this->insertFixture('audit_logs', ['ts' => '2026-12-01 08:00:00', 'user' => 'Cora Cashier', 'action' => 'Opened cash shift', 'record' => 'Shift 1', 'afterValue' => 'Approved by Mia Manager']);
        $this->actingAs($this->manager);
    }

    public function test_cashier_performance_counts_each_cashier_over_the_chosen_dates(): void
    {
        $row = $this->getJson('/reports/data?type=cashier_performance&from=2026-12-01&to=2026-12-31')->assertOk()->json('rows.0');
        $this->assertSame('Cora Cashier', $row['cashier']);
        $this->assertSame(2, $row['transactions']);
        $this->assertEquals(150, $row['gross']);
        $this->assertEquals(10, $row['refunded']);
        $this->assertEquals(140, $row['net']);
        $this->assertEquals(75, $row['average']);
        $this->assertSame(1, $row['voids']);
        $this->assertSame(1, $row['shifts']);
        $this->assertEquals(-5, $row['cashVariance']);
        $all = $this->getJson('/reports/data?type=cashier_performance')->assertOk()->json('rows.0');
        $this->assertSame(3, $all['transactions']);
    }

    public function test_manager_performance_counts_approvals_and_shift_sign_offs(): void
    {
        $row = $this->getJson('/reports/data?type=manager_performance&from=2026-12-01&to=2026-12-31')->assertOk()->json('rows.0');
        $this->assertSame('Mia Manager', $row['manager']);
        $this->assertSame(1, $row['refunds']);
        $this->assertSame(1, $row['voids']);
        $this->assertSame(0, $row['exchanges']);
        $this->assertSame(1, $row['shiftApprovals']);
        $this->getJson('/reports/data?type=manager_performance&from=2026-12-31')->assertOk()->assertJsonPath('rows.0.voids', 0);
        $this->get('/reports/data?type=manager_performance&format=csv')->assertOk();
        $this->get('/reports/data?type=cashier_performance&format=xlsx')->assertOk();
    }

    public function test_payment_void_exchange_write_off_and_disposal_reports(): void
    {
        DB::table('transactions')->where('uuid', 'A')->update(['paymentMode' => 'Cash', 'tendered' => 120, 'paid' => 100, 'changeAmount' => 20]);
        DB::table('transactions')->where('uuid', 'B')->update(['paymentMode' => 'QR Ph', 'paid' => 50, 'referenceNo' => 'QR-1', 'status' => 'Paid']);
        DB::table('transactions')->where('uuid', 'OLD')->update(['status' => 'Partially Refunded']);
        DB::table('transactions')->where('uuid', 'V')->update(['paymentMode' => 'Cash', 'tendered' => 70, 'paid' => 70]);
        $this->insertFixture('transaction_approvals', ['transaction_uuid' => 'A', 'manager_id' => $this->manager->id, 'requested_by' => $this->cashier->id, 'action' => 'exchange', 'reason' => 'Wrong size', 'created_at' => '2026-12-03 09:00:00']);
        $this->insertFixture('products', ['id' => 1, 'name' => 'Biscuit', 'category' => 'Snacks', 'stock' => 5]);
        $this->insertFixture('inventory_batches', ['id' => 1, 'productId' => 1, 'quantityReceived' => 10, 'quantityRemaining' => 5, 'unitCost' => 4, 'receivedDate' => '2026-11-01', 'batchNumber' => 'B-1', 'source' => 'receiving', 'created_at' => '2026-11-01 08:00:00']);
        foreach ([['Write-off', 3, 'Damaged', '2026-12-02 10:00:00'], ['Disposal', 2, 'Expired', '2026-12-02 11:00:00'], ['Write-off', 1, 'Old', '2026-10-01 10:00:00']] as $i => [$type, $qty, $reason, $at]) {
            $this->insertFixture('inventory_events', ['requestKey' => 'k'.$i, 'batchId' => 1, 'productId' => 1, 'type' => $type, 'quantity' => $qty, 'reason' => $reason, 'actor' => 'Mia Manager', 'created_at' => $at]);
        }
        $payments = $this->getJson('/reports/data?type=payments&from=2026-12-01&to=2026-12-31')->assertOk();
        $this->assertSame(['Completed'], array_unique(array_column($payments->json('rows'), 'status')));
        $this->assertCount(2, $payments->json('rows')); // Voided, refunded and cancelled sales are not listed.
        $this->assertSame('Cash (₱)', array_keys($payments->json('summary'))[1]);
        $this->assertSame(['QR Ph'], array_unique(array_column($this->getJson('/reports/data?type=payments&paymentMode=QR%20Ph')->assertOk()->json('rows'), 'mode')));
        $this->getJson('/reports/data?type=payments&paymentMode=Cheque')->assertUnprocessable();
        $void = $this->getJson('/reports/data?type=voided_sales')->assertOk();
        $this->assertSame([['Mia Manager', 70]], array_map(fn ($r) => [$r['approver'], $r['total']], $void->json('rows')));
        $this->assertSame('Wrong size', $this->getJson('/reports/data?type=exchanged_sales')->assertOk()->json('rows.0.reason'));
        $writeOff = $this->getJson('/reports/data?type=write_offs&from=2026-12-01')->assertOk();
        $this->assertSame([3], array_column($writeOff->json('rows'), 'quantity'));
        $this->assertEquals(12, $writeOff->json('rows.0.value'));
        $this->assertSame([2], array_column($this->getJson('/reports/data?type=disposals')->assertOk()->json('rows'), 'quantity'));
        foreach (['payments', 'write_offs', 'disposals', 'voided_sales', 'exchanged_sales'] as $type) $this->get('/reports/data?type='.$type.'&format=csv')->assertOk();
    }
}

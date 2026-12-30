<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TransactionNumber;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;
use ZipArchive;

class ReportsTest extends TestCase
{
    use RefreshDatabase;
    use \Tests\Concerns\UsesWorkspaceFixtures;

    protected function setUp(): void
    {
        parent::setUp();
        $manager = User::factory()->create(['role' => 'manager', 'status' => 'Active']);
        $this->assignWorkspace($manager);
        $this->actingAs($manager);
        $this->insertFixture('brands', ['id' => 1, 'name' => 'Example']);
        $this->insertFixture('subcategories', ['id' => 1, 'name' => 'Juice', 'category' => 'Beverages']);
        $this->insertFixture('suppliers', ['id' => 1, 'name' => 'Supplier']);
        $this->insertFixture('products', [
            ['id' => 1, 'name' => '=Danger,<script>', 'category' => 'Beverages', 'brandId' => 1, 'subcategoryId' => 1, 'supplierId' => 1, 'stock' => 2, 'minStock' => 5],
            ['id' => 2, 'name' => 'Other', 'category' => 'Snacks', 'brandId' => null, 'subcategoryId' => null, 'supplierId' => null, 'stock' => 20, 'minStock' => 5],
        ]);
        foreach (['2026-10-01', '2026-10-06', '2026-10-07'] as $index => $date) {
            $this->insertFixture('stock_movements', ['productId' => 1, 'quantityChange' => 1, 'quantityBefore' => 1, 'quantityAfter' => 2, 'referenceType' => 'receiving', 'referenceId' => (string) $index, 'created_at' => $date.' 12:00:00']);
            $this->insertFixture('transactions', ['uuid' => 'sale-'.$index, 'date' => $date, 'status' => 'Completed']);
            TransactionNumber::assign('sale-'.$index, $date);
            $this->insertFixture('transaction_lines', ['transaction_uuid' => 'sale-'.$index, 'productId' => 1, 'name' => '=Danger,<script>', 'qty' => 1, 'unitPrice' => 10, 'lineTotal' => 10]);
            $this->insertFixture('inventory_batches', ['productId' => 1, 'supplierId' => 1, 'quantityReceived' => 2, 'quantityRemaining' => 2, 'unitCost' => 10, 'receivedDate' => $date, 'source' => 'receiving', 'created_at' => $date]);
        }
    }

    public function test_excel_export_is_a_real_workbook_with_filtered_rows_and_numeric_cells(): void
    {
        $response = $this->get('/reports/data?type=sales&from=2026-10-06&to=2026-10-06&format=xlsx')
            ->assertOk()->assertHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

        $zip = new ZipArchive;
        $this->assertTrue($zip->open($response->baseResponse->getFile()->getPathname()) === true);
        $sheet = $zip->getFromName('xl/worksheets/sheet1.xml');
        $summary = $zip->getFromName('xl/worksheets/sheet2.xml');
        $this->assertIsString($sheet);
        $this->assertIsString($summary);
        $this->assertStringContainsString('=Danger,&lt;script&gt;', $sheet);
        $this->assertStringContainsString('2026-10-06', $sheet);
        $this->assertStringNotContainsString('2026-10-07', $sheet);
        $this->assertMatchesRegularExpression('/<c r="[A-Z]+2"><v>10<\/v><\/c>/', $sheet);
        $this->assertStringContainsString('Sales', $summary);
        $zip->close();
    }

    public function test_date_and_product_filters_apply_to_all_dated_reports(): void
    {
        foreach (['sales', 'receipts', 'movements'] as $type) {
            $query = http_build_query(['type' => $type, 'from' => '2026-10-06', 'to' => '2026-10-06', 'category' => 'Beverages', 'brandId' => 1, 'subcategoryId' => 1, 'supplierId' => 1, 'productId' => 1]);
            $this->getJson('/reports/data?'.$query)->assertOk()->assertJsonCount(1, 'rows');
            $this->get('/reports/data?'.$query.'&format=print')->assertOk()->assertSee('1 records')->assertSee('&lt;script&gt;', false);
            $csv = $this->get('/reports/data?'.$query.'&format=csv')->assertOk()->streamedContent();
            $this->assertStringContainsString("'=Danger", $csv);
            $this->assertStringNotContainsString('2026-10-07', $csv);
        }
    }

    public function test_general_exports_only_the_selected_tables(): void
    {
        $csv=file_get_contents($this->get('/reports/data?type=general&format=csv&tables=sales,payables')->assertOk()->baseResponse->getFile()->getPathname());
        $this->assertStringContainsString('Transaction No.',$csv);
        $this->assertStringContainsString('Supplier Balance',$csv);
        $this->assertStringNotContainsString('Current Inventory',$csv);
        $this->assertStringContainsString('Tables,"Sales Transaction Detail, Supplier Balance"',$csv);
        $excel=$this->get('/reports/data?type=general&format=xlsx&tables=sales,inventory,movements')->assertOk();
        $zip=new \ZipArchive;$zip->open($excel->baseResponse->getFile()->getPathname());
        $this->assertSame(3,substr_count($zip->getFromName('xl/workbook.xml'),'<sheet '));$zip->close();
        $this->get('/reports/data?type=general&format=print&tables=expiry')->assertOk()->assertSee('Printable Expiration')->assertDontSee('Current Inventory');
        $this->assertCount(8,$this->getJson('/reports/data?type=general&tables=sales')->assertOk()->json('sections'));
    }

    public function test_general_summary_matches_scoped_component_reports_and_exports(): void
    {
        DB::table('products')->insert(['id'=>999,'name'=>'Unowned','stock'=>9999]);
        $dates='&from=2026-10-06&to=2026-10-06';
        $general=$this->getJson('/reports/data?type=general'.$dates)->assertOk()->json();
        foreach (['sales'=>'Sales','inventory'=>'Current Inventory','receipts'=>'Receipts','movements'=>'Stock Movements','expiry'=>'Expiry','receiving'=>'Receiving Audit','orders'=>'Purchase Orders','payables'=>'Supplier Balance'] as $type=>$section) {
            $part=$this->getJson('/reports/data?type='.$type.($type==='inventory'?'':$dates))->assertOk()->json();
            $actual=collect($general['sections'])->firstWhere('type',$type);
            $this->assertSame($part['summary'],$actual['summary']);
            $this->assertSame($part['columns'],$actual['columns']);
            $this->assertSame($part['rows'],$actual['rows']);
        }
        $this->assertStringNotContainsString('Unowned',json_encode($general));
        $this->get('/reports/data?type=general'.$dates.'&format=print')->assertOk()->assertSee('General Report');
        $archive=$this->get('/reports/data?type=general'.$dates.'&format=csv')->assertOk();
        $archive->assertHeader('Content-Type','text/csv; charset=UTF-8');
        $csv=file_get_contents($archive->baseResponse->getFile()->getPathname());
        $this->assertStringContainsString('Transaction No.',$csv);
        $this->assertStringContainsString('Current Inventory',$csv);
        $this->assertStringNotContainsString('Unowned',$csv);
        $this->assertStringContainsString('2026-10-06',$csv);
        $excel=$this->get('/reports/data?type=general'.$dates.'&format=xlsx')->assertOk();
        $zip=new \ZipArchive;$zip->open($excel->baseResponse->getFile()->getPathname());
        $this->assertSame(8,substr_count($zip->getFromName('xl/workbook.xml'),'<sheet '));$zip->close();
        $this->get('/reports/data?type=general'.$dates.'&format=pdf')->assertOk()->assertHeader('Content-Type','application/pdf');
        $this->actingAs(User::factory()->create(['role'=>'cashier']))->getJson('/reports/data?type=general')->assertForbidden();
    }

    public function test_current_inventory_filter_and_admin_access(): void
    {
        $this->actingAs($this->assignMember(User::factory()->create(['role' => 'admin', 'status' => 'Active'])));
        $this->insertFixture('categories', ['name' => 'Beverages', 'status' => 'Active']);
        // Keep the book balance consistent with the three two-unit batches.
        DB::table('products')->where('id', 1)->update(['stock' => 6, 'minStock' => 7]);
        $this->getJson('/reports/data?type=inventory&lowStock=1&brandId=1')->assertOk()->assertJsonCount(1, 'rows')->assertJsonPath('rows.0.id', 1);
        $this->getJson('/reports/data?type=inventory&category=Missing')->assertOk()->assertJsonCount(0, 'rows');
    }

    public function test_receiving_audit_filters_and_exports(): void
    {
        $this->insertFixture('purchase_orders', ['id' => 'PO-AUDIT', 'supplierId' => 1]);
        foreach (['Missing items', 'Damaged stock', null] as $i => $type) {
            $this->insertFixture('receiving_records', ['id' => 'R-'.$i, 'poId' => 'PO-AUDIT', 'date' => '2026-10-22', 'deliveryStatus' => $type ? 'Partially Received' : 'Fully Received', 'discrepancy' => (bool) $type, 'discrepancyType' => $type]);
            $this->insertFixture('receiving_record_lines', ['receivingId' => 'R-'.$i, 'productId' => 1, 'deliveredQty' => 2, 'conditionText' => $i === 1 ? 'Damaged' : 'Accepted']);
        }
        foreach (['missing', 'damaged', 'none'] as $audit) {
            $this->getJson('/reports/data?type=receiving&audit='.$audit)->assertOk()->assertJsonCount(1, 'rows')->assertJsonPath('rows.0.reportPo', 'PO-AUDIT');
        }
        $this->getJson('/reports/data?type=receiving&status=Fully%20Received')->assertOk()->assertJsonCount(3, 'rows')->assertJsonPath('columns.Remarks', 'remarks')->assertJsonPath('rows.0.remarks', 'Received as ordered');
        $this->get('/reports/data?type=receiving&format=print')->assertOk();
        $this->get('/reports/data?type=receiving&format=pdf')->assertOk();
        $this->assertStringContainsString('PO-AUDIT', $this->get('/reports/data?type=receiving&format=csv')->assertOk()->streamedContent());
    }

    public function test_expiration_audit_statuses_filters_and_exports(): void
    {
        $this->travelTo(\Carbon\Carbon::parse('2026-10-22 12:00:00', 'Asia/Manila'));
        DB::table('inventory_batches')->delete();
        foreach ([0, 7, 30, 31] as $days) {
            $this->insertFixture('inventory_batches', ['productId' => 1, 'supplierId' => 1, 'quantityReceived' => 2, 'quantityRemaining' => 2, 'unitCost' => 10, 'receivedDate' => '2026-10-01', 'source' => 'receiving', 'created_at' => now(), 'expiryDate' => now()->addDays($days)->toDateString()]);
        }
        $this->getJson('/reports/data?type=expiry')->assertOk()->assertJsonCount(4, 'rows')
            ->assertJsonPath('rows.0.status', 'Near Expiry')->assertJsonPath('rows.1.status', 'Near Expiry')
            ->assertJsonPath('rows.2.status', 'Expired')->assertJsonPath('rows.3.status', 'Good');
        $this->getJson('/reports/data?type=expiry&expiryStatus=Nearly%20expired')->assertOk()->assertJsonCount(2, 'rows')->assertJsonPath('rows.0.status', 'Near Expiry');
        $this->getJson('/reports/data?type=expiry&expiryStatus=Expired')->assertOk()->assertJsonCount(1, 'rows')->assertJsonPath('rows.0.status', 'Expired');
        $this->getJson('/reports/data?type=expiry&expiryStatus=Critical&category=Beverages')->assertOk()->assertJsonCount(1, 'rows');
        $this->getJson('/reports/data?type=expiry&from=2026-10-29&to=2026-10-29')->assertOk()->assertJsonCount(1, 'rows');
        $this->get('/reports/data?type=expiry&format=print')->assertOk()->assertSee('Printable Expiration');
        $csv = $this->get('/reports/data?type=expiry&format=csv')->assertOk()->streamedContent();
        $this->assertStringContainsString('Near Expiry', $csv);
        $this->get('/reports/data?type=expiry&format=pdf')->assertOk()->assertHeader('Content-Type', 'application/pdf');
    }

    public function test_sales_chart_time_and_refund_summary_use_recorded_lines(): void
    {
        DB::table('transaction_lines')->where('transaction_uuid', 'sale-1')->update(['created_at' => '2026-10-06 14:30:00', 'refundedAmount' => 3]);
        $this->getJson('/reports/data?type=sales&from=2026-10-06&to=2026-10-06')
            ->assertOk()->assertJsonPath('rows.0.time', '14:30')
            ->assertJsonPath('summary.Net sales (₱)', '7.00');
    }

    public function test_chart_time_converts_storage_timezone_and_uses_one_time_per_transaction(): void
    {
        config(['app.timezone' => 'UTC']);
        DB::table('transaction_lines')->where('transaction_uuid', 'sale-1')->update(['created_at' => '2026-10-06 04:59:00']);
        $this->insertFixture('transaction_lines', ['transaction_uuid' => 'sale-1', 'productId' => 2, 'name' => 'Other', 'qty' => 1, 'unitPrice' => 10, 'lineTotal' => 10, 'created_at' => '2026-10-06 05:00:00']);
        $this->getJson('/reports/data?type=sales&from=2026-10-06&to=2026-10-06')
            ->assertOk()->assertJsonPath('rows.0.time', '12:59')->assertJsonPath('rows.1.time', '12:59');
    }

    public function test_transaction_numbers_remain_stable_across_filters_and_exports(): void
    {
        $number = TransactionNumber::assign('sale-1', '2026-10-06');
        $this->assertMatchesRegularExpression('/^TXN-20261006-\d{6}$/', $number);
        $this->assertSame($number, TransactionNumber::assign('sale-1', '2026-10-07'));
        $this->assertDatabaseCount('transaction_numbers', 3);
        $query = '/reports/data?type=sales&from=2026-10-06&to=2026-10-06';
        $this->getJson($query)->assertJsonPath('rows.0.reference', $number)->assertJsonPath('summary.Transactions', '1')->assertJsonPath('summary.Net sales (₱)', '10.00');
        $this->get($query.'&format=print')->assertOk()->assertSee($number)->assertSee('PREPARED BY')->assertSee('10.00');
        $this->assertStringContainsString($number, $this->get($query.'&format=csv')->streamedContent());
        $this->insertFixture('stock_movements', ['productId' => 1, 'quantityChange' => -1, 'quantityBefore' => 2, 'quantityAfter' => 1, 'referenceType' => 'checkout', 'referenceId' => 'sale-1', 'created_at' => '2026-10-08 12:00:00']);
        $this->getJson('/reports/data?type=movements&from=2026-10-08')->assertOk()->assertJsonPath('rows.0.reference', $number);
    }

    public function test_migration_numbers_older_transactions_without_changing_their_ids(): void
    {
        $migration = require database_path('migrations/2026_10_06_000004_add_transaction_numbers.php');
        $migration->down();
        $migration->up();
        $this->assertDatabaseCount('transaction_numbers', 3);
        $this->assertDatabaseHas('transactions', ['uuid' => 'sale-1']);
        $this->assertDatabaseHas('transaction_lines', ['transaction_uuid' => 'sale-1']);
        $this->getJson('/reports/data?type=sales&from=2026-10-06&to=2026-10-06')->assertJsonPath('rows.0.reference', 'TXN-20261006-000002');
    }

    public function test_validation_and_access_control(): void
    {
        $this->getJson('/reports/data?type=sales&from=2026-10-07&to=2026-10-01')->assertUnprocessable();
        $this->getJson('/reports/data?type=unknown')->assertUnprocessable();
        $this->actingAs(User::factory()->create(['role' => 'cashier', 'status' => 'Active']));
        foreach (['json', 'csv', 'print', 'pdf', 'xlsx'] as $format) {
            $this->getJson('/reports/data?type=inventory&format='.$format)->assertForbidden();
        }
    }

    public function test_pdf_download_is_a_real_attachment_for_every_report_type(): void
    {
        foreach (['sales', 'inventory', 'receipts', 'movements'] as $type) {
            $response = $this->get('/reports/data?type='.$type.'&format=pdf&from=2026-10-06&to=2026-10-06');
            $response->assertOk()->assertHeader('Content-Type', 'application/pdf');
            $this->assertStringContainsString('attachment;', $response->headers->get('Content-Disposition'));
            $this->assertStringStartsWith('%PDF-', $response->getContent());
            $this->assertStringContainsString('%%EOF', $response->getContent());
        }
    }
    public function test_reports_refuse_future_dates_except_for_expiration(): void
    {
        $tomorrow = now()->addDay()->toDateString();
        foreach (['sales', 'movements', 'receiving'] as $type) {
            $this->getJson('/reports/data?type='.$type.'&to='.$tomorrow)->assertUnprocessable()->assertJsonValidationErrors('to');
            $this->getJson('/reports/data?type='.$type.'&from='.$tomorrow)->assertUnprocessable()->assertJsonValidationErrors('from');
            $this->getJson('/reports/data?type='.$type.'&to='.now()->toDateString())->assertOk();
        }
        $this->getJson('/reports/data?type=expiry&to='.$tomorrow)->assertOk();
    }
}

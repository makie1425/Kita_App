<?php
namespace App\Console\Commands;

use App\Http\Controllers\{CashierShiftController, InventoryWorkflowController, ManagerWorkflowController, OperationsController, TransactionController};
use App\Models\User;
use App\Services\{PurchaseWorkflow, StockReceiptWorkflow, WorkspaceRead};
use Illuminate\Console\Command;
use Illuminate\Http\Request;
use Illuminate\Support\{Carbon, Str};
use Illuminate\Support\Facades\{Auth, DB};

/** Replaces one workspace's business records with sample grocery data. Accounts are never touched. */
class LoadDemoData extends Command
{
    protected $signature = 'demo:load {admin} {manager} {--sales=300} {--store=grocery : grocery or convenience} {--link : give the Admin access to the Manager workspace when missing} {--apply}';
    protected $description = 'Replace business records of the manager workspace with sample grocery data (accounts are kept)';

    // Children first.
    private const TABLES = ['supplier_products','promotion_products','inventory_allocations','transaction_return_lines','transaction_approvals','transaction_lines','inventory_count_lines','receiving_carryover_resolutions','inventory_batches','physical_inventory_lots','item_request_lines','purchase_order_lines','receiving_record_lines','cashier_shift_entries','adjustment_evidence','adjustments','audit_logs','batch_recall_affected','cashier_shifts','discount_approvals','field_version_history','grocery_expansion_steps','grocery_imports','inventory_counts','inventory_events','item_requests','notifications','override_decisions','product_units','promotions','purchase_budget_requests','purchase_orders','receiving_carryovers','receiving_deliveries','receiving_inspections','receiving_obligation_events','receiving_records','sales_log','stock_movements','stock_receipts','supplier_contacts','supplier_settlements','transactions','products','brands','subcategories','categories','suppliers'];

    private User $admin;
    private User $manager;
    private User $cashier;
    private int $workspace;
    private Carbon $today;
    private array $products = [];

    public function handle(): int
    {
        $this->admin = User::where('email', $this->argument('admin'))->firstOrFail();
        $this->manager = User::where('email', $this->argument('manager'))->firstOrFail();
        if ($this->admin->normalizedRole() !== 'admin' || $this->manager->normalizedRole() !== 'manager') {
            $this->error('The first account must be an Admin and the second a Manager.');
            return self::FAILURE;
        }
        $this->workspace = (int) WorkspaceRead::forUser($this->manager);
        if (!$this->workspace) { $this->error('The Manager has no workspace.'); return self::FAILURE; }
        $this->cashier = User::where('workspace_id', $this->workspace)->where('role', 'cashier')->where('status', 'Active')->first() ?? $this->manager;

        foreach ([$this->admin, $this->manager, $this->cashier] as $account) {
            $this->line(sprintf('  %s: role=%s workspace=%s status=%s membership=%s scope=%s', $account->email, $account->normalizedRole(), $account->workspace_id, $account->status,
                DB::table('workspace_memberships')->where('user_id', $account->id)->where('user_role', $account->normalizedRole())->where('workspace_id', $account->workspace_id)->where('active', true)->exists() ? 'yes' : 'NO', var_export(WorkspaceRead::forUser($account), true)));
        }
        $adminAccess = DB::table('workspace_memberships')->where('user_id', $this->admin->id)->where('user_role', $this->admin->normalizedRole())->where('workspace_id', $this->workspace)->where('active', true)->exists();
        $this->line('  Admin access to workspace '.$this->workspace.': '.($adminAccess ? 'yes' : 'NO (add --link to grant it)'));
        if (!$adminAccess && !$this->option('link')) { $this->error('The Admin cannot approve in the Manager workspace. Re-run with --link.'); return self::FAILURE; }
        $this->line('Workspace '.$this->workspace.' records that will be REPLACED (accounts are kept):');
        foreach (self::TABLES as $table) {
            $count = DB::table($table)->where('workspace_id', $this->workspace)->count();
            if ($count) $this->line("  {$table}: {$count}");
        }
        if (!$this->option('apply')) { $this->info('Preview only. Nothing changed. Add --apply to replace.'); return self::SUCCESS; }

        $clock = Carbon::getTestNow();
        $this->today = now()->startOfDay();
        request()->attributes->set('workspace_scope_snapshot', true);
        try {
            DB::transaction(function () {
                // The Admin acts inside the Manager workspace for approvals; restored below.
                $adminWorkspace = $this->admin->workspace_id;
                if (!DB::table('workspace_memberships')->where('user_id', $this->admin->id)->where('user_role', $this->admin->normalizedRole())->where('workspace_id', $this->workspace)->exists()) {
                    DB::table('workspace_memberships')->insert(['workspace_id' => $this->workspace, 'user_id' => $this->admin->id, 'user_role' => $this->admin->normalizedRole(), 'can_manage_accounts' => true, 'active' => true, 'created_at' => now(), 'updated_at' => now()]);
                }
                DB::table('users')->where('id', $this->admin->id)->where('role', $this->admin->role)->update(['workspace_id' => $this->workspace]);
                $this->admin->forceFill(['workspace_id' => $this->workspace])->syncOriginal();
                $uuids = DB::table('transactions')->where('workspace_id', $this->workspace)->pluck('uuid');
                foreach ($uuids->chunk(500) as $chunk) DB::table('transaction_numbers')->whereIn('transaction_uuid', $chunk)->delete();
                foreach (self::TABLES as $table) DB::table($table)->where('workspace_id', $this->workspace)->delete();
                $this->catalog();
                $this->purchasing();
                $this->sales();
                $this->operations();
                $this->extras();
                DB::table('users')->where('id', $this->admin->id)->where('role', $this->admin->role)->update(['workspace_id' => $adminWorkspace]);
                $this->admin->forceFill(['workspace_id' => $adminWorkspace])->syncOriginal();
            });
        } finally {
            Carbon::setTestNow($clock);
            request()->attributes->remove('workspace_scope_snapshot');
            request()->attributes->remove('workspace_verified_scopes');
            Auth::forgetUser();
        }
        $this->info('Sample data loaded.');
        return self::SUCCESS;
    }

    private function as(User $actor, array $data = []): Request
    {
        Auth::setUser($actor);
        $request = Request::create('/', 'POST', $data);
        $request->setUserResolver(fn () => $actor);
        return $request;
    }

    private function insert(string $table, array $row): int
    {
        return DB::table($table)->insertGetId($row + ['workspace_id' => $this->workspace]);
    }

    private function catalog(): void
    {
        $this->line('Creating catalog...');
        Carbon::setTestNow(Carbon::create(2025, 1, 2, 8));
        $convenience = $this->option('store') === 'convenience';
        $suppliers = $convenience ? [
            'Metro Convenience Distributors' => ['Canned Goods','Noodles and Instant Meals','Condiments and Sauces'],
            'Refresh Beverage Trading' => ['Beverages','Coffee and Tea'],
            'DailyFresh Dairy and Bakery' => ['Dairy and Eggs','Bread and Bakery','Ready-to-Eat','Frozen Foods'],
            'Crunchtime Snacks Wholesale' => ['Snacks','Candies and Chocolates'],
            'QuickCare Personal Supply' => ['Personal Care','Health Essentials'],
            'HomeBasics Trading' => ['Household Supplies'],
        ] : [
            'Golden Harvest Trading' => ['Rice and Grains','Cooking Essentials','Baking Supplies'],
            'Metro Pantry Distributors' => ['Canned Goods','Noodles and Pasta','Condiments and Sauces','Breakfast and Spreads'],
            'BlueWave Beverage Supply' => ['Beverages','Coffee and Tea'],
            'Sunrise Dairy and Frozen' => ['Dairy and Eggs','Frozen Foods'],
            'FreshFields Produce' => ['Meat and Poultry','Seafood','Fruits and Vegetables'],
            'CleanHome Marketing' => ['Laundry and Cleaning','Household Supplies','Kitchen and Disposables','Pet Care','School and Office Supplies'],
            'CarePlus Distribution' => ['Personal Care','Baby Care','Health and Wellness'],
            'SnackHub Wholesale' => ['Snacks','Candies and Chocolates','Bread and Bakery'],
        ];
        $supplierOf = [];
        foreach ($suppliers as $name => $categories) {
            $id = (int) DB::table('suppliers')->max('id') + 1;
            $this->insert('suppliers', ['id' => $id, 'name' => $name, 'status' => 'Active', 'category' => $categories[0], 'contact' => 'Sales Department', 'phone' => '0900-000-00'.str_pad((string) count($supplierOf), 2, '0', STR_PAD_LEFT), 'email' => 'orders@'.Str::slug($name).'.example.invalid', 'address' => 'Calapan City, Oriental Mindoro', 'notes' => 'Delivers every week.']);
            foreach ($categories as $category) $supplierOf[$category] = $id;
        }
        $lines = array_values(array_filter(array_map('trim', file(database_path('demo/'.($convenience ? 'convenience' : 'grocery').'.txt')))));
        $brands = $subs = [];
        $number = 0;
        for ($i = 0; $i < count($lines); $i += 2) {
            $category = $lines[$i];
            $perishable = in_array($category, ['Dairy and Eggs','Bread and Bakery','Frozen Foods','Meat and Poultry','Seafood','Fruits and Vegetables','Ready-to-Eat']);
            $this->insert('categories', ['name' => $category, 'status' => 'Active', 'classification' => $perishable ? 'Perishable' : 'Non-Perishable', 'created_at' => now()]);
            foreach (explode(';', $lines[$i + 1]) as $entry) {
                [$sub, $brand, $name, $unit, $cost, $price] = explode('|', $entry);
                $subs[$category.$sub] ??= $this->insert('subcategories', ['category' => $category, 'name' => $sub, 'status' => 'Active']);
                // Brands are unique by name, so each is linked to the first category that uses it.
                if ($brand !== 'Unbranded') $brands[$brand] ??= $this->insert('brands', ['name' => $brand, 'status' => 'Active', 'category' => $category, 'subcategoryId' => $subs[$category.$sub]]);
                $number++;
                $code = '20000000'.str_pad((string) $number, 4, '0', STR_PAD_LEFT);
                $sum = 0;
                foreach (str_split($code) as $j => $digit) $sum += (int) $digit * ($j % 2 ? 3 : 1);
                $id = (int) DB::table('products')->max('id') + 1;
                $row = ['id' => $id, 'name' => $name, 'category' => $category, 'subcategoryId' => $subs[$category.$sub], 'brandId' => $brands[$brand] ?? null, 'supplierId' => $supplierOf[$category], 'status' => 'Active', 'unit' => $unit, 'stockUnit' => $unit, 'purchaseUnit' => $unit, 'conversionFactor' => 1, 'stock' => 0, 'minStock' => 10, 'unitPrice' => (int) $cost, 'price' => (int) $price, 'vatClass' => 'VATable', 'barcode' => $code.((10 - $sum % 10) % 10), 'created_at' => now()];
                DB::table('products')->insert($row + ['workspace_id' => $this->workspace]);
                $this->insert('supplier_products', ['supplierId' => $row['supplierId'], 'productId' => $id, 'costPrice' => $row['unitPrice'], 'preferred' => true]);
                $this->products[] = $row;
            }
        }
    }

    private function order(array $p, int $qty, Carbon $date, string $notes = 'Weekly stock replenishment.'): string
    {
        Carbon::setTestNow($date);
        return (new PurchaseWorkflow)->create($this->as($this->manager, ['submissionKey' => (string) Str::uuid(), 'category' => $p['category'], 'notes' => $notes, 'expectedDeliveryDate' => $date->copy()->addDays(5)->toDateString(), 'lines' => [['productId' => $p['id'], 'qty' => $qty, 'unitCost' => $p['unitPrice'], 'supplierId' => $p['supplierId']]]]))->getData(true)['id'];
    }

    private function approve(string $id): void
    {
        (new PurchaseWorkflow)->review($this->as($this->admin, ['action' => 'approved', 'note' => 'Replenishment approved.']), $id);
    }

    private function receive(string $id, array $p, int $delivered, int $damaged, int $expiryDays): void
    {
        $order = DB::table('purchase_orders')->where('id', $id)->first();
        $flow = new StockReceiptWorkflow;
        $good = $delivered - $damaged;
        $result = $flow->submit($this->as($this->manager, ['requestKey' => (string) Str::uuid(), 'primaryPo' => $id, 'supplierId' => $p['supplierId'], 'deliveryDate' => now()->toDateString(), 'supplierReference' => 'DR-'.random_int(10000, 99999), 'notes' => $damaged ? 'Damaged packaging returned to supplier.' : 'Goods counted and inspected.', 'entries' => [['poId' => $id, 'version' => $order->receivingVersion, 'productId' => $p['id'], 'type' => 'current', 'delivered' => $delivered, 'damaged' => $damaged, 'damageReason' => $damaged ? 'Damaged packaging' : '', 'disposition' => 'return', 'unitCost' => $p['unitPrice'], 'lots' => [['quantity' => $good, 'supplierLot' => 'LOT-'.$p['id'].'-'.now()->format('ymdHi'), 'manufacturedDate' => now()->subDays(3)->toDateString(), 'expiryDate' => $this->today->copy()->addDays($expiryDays)->toDateString()]]]]]))->getData(true);
        if ($result['status'] === 'Pending Approval') {
            $flow->review($this->as($this->admin, ['action' => 'Approved', 'note' => 'Accept good stock and track the shortage.']), $result['id']);
            $flow->post($this->as($this->manager), $result['id']);
        }
    }

    private function purchasing(): void
    {
        $this->line('Creating purchase orders and receipts...');
        $near = ['White Bread' => 2, 'Burger Buns' => 3, 'Strawberry Yogurt' => 5, 'Fresh Milk' => 7, 'Hotdog' => 12, 'Medium Eggs' => 14, 'Sweet Ham' => 20, 'Cheese 165' => 25, 'Cup Noodles' => 30, 'Chocolate Muffin' => 45, 'Tuna Flakes' => 60, 'Powdered Milk' => 85, 'Chocolate Cake Bar' => -1, 'Prawn Crackers' => -10, 'Orange Powdered' => -30];
        // Opening stock for every product. A few stay low or out of stock.
        foreach ($this->products as $i => $p) {
            $date = Carbon::create(2025, 1, 3, 9)->addDays($i % 25);
            $days = 500 + $i % 200;
            foreach ($near as $name => $d) if (str_contains($p['name'], $name)) $days = $d;
            $qty = $i % 23 === 5 ? 6 : 60;
            // Near-expiry and expired items arrive recently so their dates stay realistic.
            if ($days < 100) { $date = $this->today->copy()->subDays(40)->setTime(9, $i % 60); $qty = 20; }
            $id = $this->order($p, $qty, $date, 'Opening stock.');
            $this->approve($id);
            Carbon::setTestNow($date->copy()->addDay());
            $this->receive($id, $p, $qty, 0, $days);
        }
        // One request or order for every status, spread over 2025 and 2026.
        $usable = array_values(array_filter($this->products, fn ($p) => DB::table('products')->where('id', $p['id'])->value('stock') >= 60));
        for ($i = 0; $i < 40; $i++) {
            $p = $usable[$i % count($usable)];
            $kind = ['received','received','received','received','received','declined','cancelled','short','damaged','replaced'][$i % 10];
            $date = Carbon::create(2025, 3, 1, 10)->addDays($i * 15);
            if ($date->gt($this->today->copy()->subDays(10))) $date = $this->today->copy()->subDays(10 + $i % 5)->setTime(10, 0);
            $id = $this->order($p, 20, $date);
            if ($kind === 'declined') { (new PurchaseWorkflow)->review($this->as($this->admin, ['action' => 'disapproved', 'note' => 'Requested quantity exceeds the monthly budget.']), $id); continue; }
            $this->approve($id);
            if ($kind === 'cancelled') { (new \App\Http\Controllers\PurchasingWorkflowController)->cancelRemainder($this->as($this->admin, ['reason' => 'Supplier cannot deliver the requested quantity.']), $id); continue; }
            Carbon::setTestNow($date->copy()->addDays(3));
            if ($kind === 'received') $this->receive($id, $p, 20, 0, 600);
            elseif ($kind === 'short') $this->receive($id, $p, 15, 0, 600);
            else {
                $this->receive($id, $p, 20, 4, 600);
                if ($kind === 'replaced') { Carbon::setTestNow($date->copy()->addDays(6)); $this->receive($id, $p, 4, 0, 600); }
            }
        }
        // Current work: waiting for review and waiting for delivery (one overdue).
        for ($i = 0; $i < 4; $i++) $this->order($usable[40 + $i], 30, $this->today->copy()->subDays($i)->setTime(8, 30), 'Restock before the weekend.');
        foreach ([20, 2, 1] as $i => $ago) $this->approve($this->order($usable[44 + $i], 24, $this->today->copy()->subDays($ago)->setTime(11, 0)));
    }

    private function sales(): void
    {
        $total = max(1, (int) $this->option('sales'));
        $this->line("Creating {$total} cash sales and drawer shifts...");
        $shifts = new CashierShiftController;
        $checkout = new TransactionController;
        $start = Carbon::create(2025, 2, 1);
        $span = (int) $start->diffInDays($this->today);
        $days = intdiv($total + 2, 3);
        $made = 0;
        for ($d = 0; $d < $days && $made < $total; $d++) {
            $day = $start->copy()->addDays($days > 1 ? intdiv($d * $span, $days - 1) : $span);
            if ($day->gte($this->today)) $day = $this->today->copy()->subDay();
            Carbon::setTestNow($day->copy()->setTime(8, 0));
            $shifts->open($this->as($this->cashier, ['openingCash' => 2000]));
            $cash = 200000;
            for ($n = 0; $n < 3 && $made < $total; $n++, $made++) {
                Carbon::setTestNow($day->copy()->setTime(9 + $n * 4, ($made * 7) % 60));
                $items = [];
                for ($k = 0; $k <= $made % 3; $k++) {
                    for ($try = 0; $try < count($this->products); $try++) {
                        $p = $this->products[($made * 7 + $k * 31 + $try) % count($this->products)];
                        $qty = 1 + ($made + $k) % 3;
                        // Only well-stocked, long-dated goods are sold in the history.
                        $ok = !isset($items[$p['id']]) && DB::table('products')->where('id', $p['id'])->value('stock') > 25
                            && DB::table('inventory_batches')->where('productId', $p['id'])->where('quantityRemaining', '>=', $qty)->where('expiryDate', '>', $this->today->copy()->addDays(100)->toDateString())->where('receivedDate', '<=', now()->toDateString())->exists();
                        if ($ok) { $items[$p['id']] = ['productId' => $p['id'], 'qty' => $qty]; break; }
                    }
                }
                if (!$items) continue;
                $amount = 0;
                foreach ($items as $item) $amount += (int) round(DB::table('products')->where('id', $item['productId'])->value('price') * 100) * $item['qty'];
                $checkout->store($this->as($this->cashier, ['uuid' => 'S'.$this->workspace.'-'.now()->format('ymdHi').'-'.$made, 'items' => array_values($items), 'paymentMode' => 'Cash', 'tendered' => ceil($amount / 10000) * 100]));
                $cash += $amount;
            }
            Carbon::setTestNow($day->copy()->setTime(20, 0));
            $difference = $d % 9 === 4 ? -2000 : ($d % 13 === 6 ? 1000 : 0);
            $shifts->close($this->as($this->cashier, ['countedCash' => ($cash + $difference) / 100, 'differenceReason' => $difference ? ($difference < 0 ? 'Short change given to a customer.' : 'Customer left the change.') : null]));
        }
    }

    private function extras(): void
    {
        $this->line('Creating stock count, returns, supplier contacts and archived records...');
        $events = new InventoryWorkflowController;
        $pool = array_values(array_filter($this->products, fn ($p) => DB::table('products')->where('id', $p['id'])->value('stock') >= 40));
        Carbon::setTestNow($this->today->copy()->subDays(4)->setTime(14, 0));
        foreach ([[32, ['Supplier return']], [33, ['Recall', 'Release recall']]] as [$index, $types]) {
            $batch = DB::table('inventory_batches')->where('productId', $pool[$index]['id'])->where('quantityRemaining', '>', 5)->first();
            foreach ($types as $type) {
                $events->event($this->as($this->manager, ['requestKey' => (string) Str::uuid(), 'batchId' => $batch->id, 'type' => $type, 'quantity' => $type === 'Supplier return' ? 4 : (int) $batch->quantityRemaining, 'reason' => ['Supplier return' => 'Wrong variant delivered.', 'Recall' => 'Possible labelling error.', 'Release recall' => 'Supplier confirmed the labels are correct.'][$type]]));
            }
        }
        Carbon::setTestNow($this->today->copy()->subDays(2)->setTime(18, 0));
        $count = (int) $events->start($this->as($this->manager, ['mode' => 'Cycle', 'category' => 'Beverages']))->getData(true)['id'];
        $lines = DB::table('inventory_count_lines')->where('countId', $count)->orderBy('productId')->get()
            ->values()->map(fn ($line, $i) => ['productId' => $line->productId, 'counted' => max(0, $line->expected - ($i === 0 ? 1 : 0))])->all();
        $events->close($this->as($this->manager, ['action' => 'Complete', 'reason' => 'Monthly beverage count; one bottle missing.', 'lines' => $lines]), $count);

        $contacts = new ManagerWorkflowController;
        foreach (DB::table('receiving_records')->where('workspace_id', $this->workspace)->where('discrepancy', true)->orderByDesc('date')->limit(3)->get() as $i => $receipt) {
            Carbon::setTestNow(Carbon::parse($receipt->date)->addDay()->setTime(10, 0)->min($this->today));
            $contacts->contact($this->as($this->manager, ['requestKey' => (string) Str::uuid(), 'contactDate' => now()->toDateString(), 'person' => 'Sales Department', 'channel' => ['Phone', 'Email', 'Message'][$i], 'notes' => 'Reported the short or damaged items.', 'outcome' => 'Supplier will check and reply.']), $receipt->id);
        }

        // Delivered goods that still need a barcode, plus inactive and discontinued records.
        $base = $this->products[array_key_last($this->products)];
        $extra = function (array $changes) use ($base) {
            $row = array_merge($base, ['id' => (int) DB::table('products')->max('id') + 1, 'brandId' => null, 'stock' => 0, 'barcode' => null, 'unit' => 'Piece', 'stockUnit' => 'Piece'], $changes);
            DB::table('products')->insert($row + ['workspace_id' => $this->workspace]);
            $this->insert('supplier_products', ['supplierId' => $row['supplierId'], 'productId' => $row['id'], 'costPrice' => $row['unitPrice'], 'preferred' => true]);
            return $row;
        };
        foreach ($this->option('store') === 'convenience' ? ['Power Bank 10000 mAh', 'Earphones Wired'] : ['Sticky Notes 100 sheets', 'Correction Tape 6 m'] as $name) {
            $p = $extra(['name' => $name, 'barcodeStatus' => 'Pending receiving']);
            $id = $this->order($p, 20, $this->today->copy()->subDays(3)->setTime(9, 0), 'New item.');
            $this->approve($id);
            Carbon::setTestNow($this->today->copy()->subDay()->setTime(9, 0));
            $this->receive($id, $p, 20, 0, 700);
        }
        Carbon::setTestNow($this->today->copy()->subDays(6)->setTime(9, 0));
        $extra(['name' => $this->option('store') === 'convenience' ? 'Disposable Raincoat' : 'Fountain Pen Blue', 'status' => 'Inactive', 'barcode' => '2000000090018']);
        $old = $extra(['name' => $this->option('store') === 'convenience' ? 'Cassette Tape Blank' : 'Typewriter Ribbon', 'barcode' => '2000000090025']);
        $events->archive($this->as($this->manager, ['kind' => 'products', 'ids' => [(string) $old['id']]]));
        $this->insert('categories', ['name' => 'Seasonal Items', 'status' => 'Active', 'classification' => 'Non-Perishable', 'created_at' => now()]);
        $events->archive($this->as($this->manager, ['kind' => 'categories', 'ids' => ['Seasonal Items']]));
        $supplier = (int) DB::table('suppliers')->max('id') + 1;
        $this->insert('suppliers', ['id' => $supplier, 'name' => 'Old Town Trading', 'status' => 'Active', 'category' => 'Household Supplies', 'contact' => 'Sales Department', 'phone' => '0900-000-0099', 'email' => 'orders@old-town-trading.example.invalid', 'address' => 'Calapan City, Oriental Mindoro', 'notes' => 'No longer delivering.']);
        $events->archive($this->as($this->manager, ['kind' => 'suppliers', 'ids' => [(string) $supplier]]));
    }

    private function operations(): void
    {
        $this->line('Creating adjustments, recalls and promotions...');
        $operations = new OperationsController;
        $pool = array_values(array_filter($this->products, fn ($p) => DB::table('products')->where('id', $p['id'])->value('stock') >= 40));
        $reasons = ['Damaged packaging found on the shelf.', 'Item broken during restocking.', 'Count is lower than recorded.'];
        for ($i = 0; $i < 12; $i++) {
            Carbon::setTestNow($this->today->copy()->subDays($i < 3 ? $i : 20 * $i)->setTime(7, $i));
            $id = $operations->storeAdjustment($this->as($this->manager, ['productId' => $pool[$i]['id'], 'qtyChange' => -2, 'reason' => 'Damaged stock', 'comment' => $reasons[$i % 3]]))->getData(true)['id'];
            if ($i >= 3) $operations->updateAdjustment($this->as($this->admin, ['status' => $i % 4 === 3 ? 'Rejected' : 'Approved']), $id);
        }
        $events = new InventoryWorkflowController;
        Carbon::setTestNow($this->today->copy()->subDays(5)->setTime(10, 0));
        foreach ([['Write-off', 3, 'Spoiled goods removed.'], ['Disposal', 2, 'Damaged items disposed.'], ['Recall', 0, 'Supplier recall notice.']] as $i => [$type, $qty, $reason]) {
            $row = DB::table('inventory_batches')->where('productId', $pool[20 + $i]['id'])->where('quantityRemaining', '>', 5)->first();
            $batch = $row?->id;
            if ($type === 'Recall') $qty = (int) ($row->quantityRemaining ?? 0);
            if ($batch) $events->event($this->as($this->manager, ['requestKey' => (string) Str::uuid(), 'batchId' => $batch, 'type' => $type, 'quantity' => $qty, 'reason' => $reason]));
        }
        // Two products run out so the out-of-stock view has examples.
        foreach ([$pool[30], $pool[31]] as $p) {
            foreach (DB::table('inventory_batches')->where('productId', $p['id'])->where('quantityRemaining', '>', 0)->get() as $batch) {
                $events->event($this->as($this->manager, ['requestKey' => (string) Str::uuid(), 'batchId' => $batch->id, 'type' => 'Write-off', 'quantity' => (int) $batch->quantityRemaining, 'reason' => 'Damaged during a storage leak.']));
            }
        }
        $promotions = new ManagerWorkflowController;
        $make = function (string $name, string $type, array $extra, Carbon $from, int $days) use ($promotions) {
            Carbon::setTestNow($from->copy()->setTime(8, 0));
            $promotions->promotion($this->as($this->manager, $extra + ['name' => $name, 'type' => $type, 'discountPct' => 10, 'startDate' => $from->toDateString(), 'endDate' => $from->copy()->addDays($days)->toDateString()]));
            return (int) DB::table('promotions')->where('workspace_id', $this->workspace)->max('id');
        };
        $make('Christmas 2025 Sale', 'Category-Wide', ['category' => 'Beverages'], Carbon::create(2025, 12, 1), 24);
        $make('Summer Snacks Promo', 'Category-Wide', ['category' => 'Snacks'], Carbon::create(2026, 4, 1), 30);
        $make('Holiday Pantry Deals', 'Category-Wide', ['category' => 'Canned Goods'], $this->today->copy()->subDays(3), 30);
        $make('New Year Treats', 'Category-Wide', ['category' => 'Candies and Chocolates'], $this->today->copy()->addDays(10), 20);
        $ended = $make('Cleaning Week', 'Category-Wide', ['category' => $this->option('store') === 'convenience' ? 'Personal Care' : 'Laundry and Cleaning'], $this->today->copy()->subDays(8), 20);
        Carbon::setTestNow($this->today->copy()->subDays(2)->setTime(9, 0));
        $promotions->endPromotion($this->as($this->manager), $ended);
        // Keep the notification list to recent items.
        DB::table('notifications')->where('workspace_id', $this->workspace)->where('created_at', '<', $this->today->copy()->subDays(30))->delete();
        DB::table('notifications')->where('workspace_id', $this->workspace)->where('created_at', '<', $this->today->copy()->subDays(3))->update(['read_at' => $this->today]);
    }
}

<?php

namespace App\Http\Controllers;

use App\Services\FifoInventory;
use App\Services\InventoryRules;
use App\Services\PurchaseWorkflow;
use App\Services\PurchaseBudget;
use App\Services\ReceivingCarryover;
use App\Services\ReceivingRemarks;
use App\Services\ReceivingNumber;
use App\Services\StockMovement;
use App\Services\WorkflowNotifications;
use App\Services\WorkspaceRead;
use App\Services\WorkspaceWrite;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class PurchasingController extends Controller
{
    public function index(Request $request)
    {
        InventoryRules::authorize($request);
        $request->attributes->set('workspace_scope_snapshot', true);
        try {
        $requestLines = \App\Services\WorkspaceRead::table('item_request_lines')->orderBy('id')->get()->groupBy('requestId');
        $requests = \App\Services\WorkspaceRead::table('item_requests')->orderByDesc('dateRequested')->orderByDesc('id')->get()->map(function ($record) use ($requestLines) {
            $record->lines = $requestLines->get($record->id, collect());
            unset($record->submissionKey, $record->submissionHash);

            return $record;
        });
        $orders = \App\Services\WorkspaceRead::table('purchase_orders')->orderByDesc('created')->orderByDesc('id')->get();
        $lines = \App\Services\WorkspaceRead::table('purchase_order_lines')->orderBy('id')->get()->groupBy('poId');
        $receipts = \App\Services\WorkspaceRead::table('receiving_records')->orderByDesc('received_at')->orderByDesc('id')->get();
        $receiptLines = \App\Services\WorkspaceRead::table('receiving_record_lines')->orderBy('id')->get()->groupBy('receivingId');
        $contacts = \App\Services\WorkspaceRead::table('supplier_contacts')->orderByDesc('id')->get()->groupBy('receiptId');
        foreach ($receipts as $receipt) {
            $receipt->remarks = ReceivingRemarks::forReceipt($receipt);
            $receipt->contacts = $contacts->get($receipt->id, collect());
            $receipt->lines = $receiptLines->get($receipt->id, collect());
            unset($receipt->payloadHash, $receipt->idempotencyKey);
        }
        $budgetRequests = \App\Services\WorkspaceRead::table('purchase_budget_requests')->orderByDesc('id')->get()->groupBy('poId');
        $requestsById = $requests->keyBy('id');
        $receiptsByOrder = $receipts->groupBy('poId');
        $carryovers = \App\Services\WorkspaceRead::table('receiving_carryovers')->get();
        $incoming = $carryovers->groupBy('targetLine')->map(fn ($rows) => (int) $rows->sum(fn ($row) => $row->quantity - $row->receivedQty - $row->releasedQty));
        $followUps = \App\Services\WorkspaceRead::table('audit_logs')->where('action', 'Delivery follow-up')->orderByDesc('ts')->orderByDesc('id')->get(['record', 'user', 'ts', 'afterValue'])
            ->groupBy('record')->map(fn ($rows) => $rows->map(fn ($row) => (array) json_decode($row->afterValue, true) + ['actor' => $row->user, 'at' => $row->ts])->values());
        foreach ($orders as $order) {
            $order->followUps = $followUps->get($order->id, collect());
            $order->budgetRequests = $budgetRequests->get($order->id, collect());
            $order->additionalApprovedValue = (float) $order->budgetRequests->where('status', 'Approved')->sum('amount');
            $order->receivingBalance = max(0, round((float) $order->orderedValue, 2) - (float)$order->deliveredValue);
            $order->lines = $lines->get($order->id, collect());
            foreach ($order->lines as $line) {
                $remaining = max(0, ReceivingCarryover::remaining($line) - $incoming->get($line->id, 0));
                $damage = min($remaining, (int) ($line->damageOutstanding ?? 0));
                $line->obligation = ['missing'=>$remaining-$damage, 'damaged'=>$damage, 'unclassified'=>$line->damageOutstanding===null && (int)$line->deliveredQty>0, 'total'=>$remaining];
            }
            $order->request = $requestsById->get($order->itemRequestId);
            $order->receipts = $receiptsByOrder->get($order->id, collect())->values();
            $order->fulfillmentStatus = $order->status === 'Cancelled' ? 'Cancelled' : ($order->receipts->isEmpty() ? 'Awaiting delivery' : ($order->lines->contains(fn ($l) => ReceivingCarryover::remaining($l) > 0) ? 'Partially Received' : 'Fully Received'));
            $order->remarks = $order->receipts->isEmpty() ? 'Awaiting delivery' : $order->receipts->pluck('remarks')->implode(' | ');
        }

        return response()->json(['stockReceipts'=>\App\Services\StockReceiptWorkflow::listing(), 'requests' => $requests, 'orders' => $orders, 'carryovers'=>$carryovers, 'resolutions'=>\App\Services\WorkspaceRead::table('receiving_carryover_resolutions')->get(), 'inspections'=>\App\Services\WorkspaceRead::table('receiving_inspections')->orderBy('id')->get()])->header('Cache-Control', 'no-store');
        } finally {
            $request->attributes->remove('workspace_scope_snapshot');
            $request->attributes->remove('workspace_verified_scopes');
        }
    }

    public function carryover(Request $request, string $id) { return ReceivingCarryover::allocate($request, $id); }
    public function releaseCarryover(Request $request, int $id) { return ReceivingCarryover::release($request, $id); }

    public function receive(Request $request, string $id, ?string $deliveryBatch = null, ?array $inspectionLots = null)
    {
        InventoryRules::authorize($request, ['manager', 'superadmin', 'super_admin']);
        $data = $request->validate([
            'idempotencyKey' => ['required', 'uuid'],
            'version' => ['required', 'integer', 'min:0'],
            'receivedDate' => ['required', 'date_format:Y-m-d', 'before_or_equal:today'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'paymentDueDate' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:receivedDate'],
            'supplierDocument' => ['nullable', 'string', 'max:100'],
            'lines' => ['required', 'array', 'min:1', 'max:500'],
            'lines.*.productId' => ['required', 'integer', 'distinct'],
            'lines.*.substituteProductId' => ['nullable', 'integer'],
            'lines.*.substitutionReason' => ['nullable', 'in:missing,damaged'],
            'lines.*.qty' => ['required', 'integer', 'between:0,1000000'],
            'lines.*.damagedQty' => ['sometimes','integer','between:0,1000000'],
            'lines.*.damageReason' => ['nullable','string','max:500'],
            'lines.*.unitCost' => ['sometimes', ...InventoryRules::moneyRules()],
            'lines.*.batchNumber' => ['nullable', 'string', 'max:80'],
            'lines.*.expiryDate' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:receivedDate'],
            'lines.*.lotNumber' => ['nullable', 'string', 'max:40'],
            'lines.*.manufacturedDate' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:receivedDate'],
        ]);
        if (!empty($data['paymentDueDate']) || !empty($data['supplierDocument'])) \App\Services\SupplierAccounts::requireReady();
        // Generated from the PO and receiving version; ignore client-supplied references.
        $data['deliveryReference'] = $id.'-R'.str_pad((string) ($data['version'] + 1), 3, '0', STR_PAD_LEFT);
        $data['lines'] = collect($data['lines'])->sortBy('productId')->values()->all();
        $hash = hash('sha256', json_encode([$id, $data['deliveryReference'], $data['receivedDate'], $data['notes'] ?? '', $data['lines'], ...(!empty($data['paymentDueDate']) || !empty($data['supplierDocument']) ? [$data['paymentDueDate'] ?? null, $data['supplierDocument'] ?? null] : [])]));

        return DB::transaction(function () use ($request, $id, $data, $hash, $deliveryBatch, $inspectionLots) {
            InventoryRules::lockActor($request);
            DB::table('inventory_sequences')->where('name', 'purchase_orders')->lockForUpdate()->first();
            $sourceIds=WorkspaceRead::table('receiving_carryovers')->where('targetPo',$id)->pluck('sourcePo')->push($id)->unique()->all();
            $lockedOrders=WorkspaceRead::table('purchase_orders')->whereIn('id',$sourceIds)->orderBy('id')->lockForUpdate()->get();
            $order=$lockedOrders->firstWhere('id',$id);
            abort_unless($order, 404, 'Purchase order not found.');
            $existing = WorkspaceRead::table('receiving_records')->where('idempotencyKey', $data['idempotencyKey'])->first();
            if ($existing) {
                $linkedDelivery = WorkspaceRead::table('receiving_carryovers')->where('sourcePo', $id)->where('targetPo', $existing->poId)->exists();
                abort_unless(($existing->poId === $id || $linkedDelivery) && $existing->payloadHash === $hash, 409, 'This receiving key was already used for another submission.');

                return response()->json(['message' => 'Delivery was already recorded; inventory was not added again.', 'id' => $existing->id, 'poId' => $existing->poId, 'status'=>WorkspaceRead::table('purchase_orders')->where('id', $existing->poId)->value('status')]);
            }
            abort_unless(WorkspaceRead::table('purchase_order_lines')->where('poId', $id)->get()->contains(fn ($line) => ReceivingCarryover::remaining($line) > 0), 409, 'This purchase order is fully received.');
            $purchaseRequest = WorkspaceRead::table('item_requests')->where('id', $order->itemRequestId)->first();
            abort_unless($purchaseRequest && in_array($purchaseRequest->status, [PurchaseWorkflow::WAITING, 'Partially Received', 'Approved', 'Completed', 'Received with Discrepancy']), 409, 'The linked purchase request is not approved.');
            // The previous approval endpoint created Draft orders from approved requests.
            $approvedLegacyDraft = $order->status === 'Draft' && $purchaseRequest->status === 'Approved';
            abort_unless($approvedLegacyDraft || in_array($order->status, [PurchaseWorkflow::WAITING, 'Partially Received', 'Approved', 'Ordered', 'Completed', 'Received with Discrepancy']), 409, 'Only an approved PO awaiting delivery can receive stock.');
            abort_unless((int) $order->receivingVersion === $data['version'], 409, 'Another delivery was recorded. Refresh this PO before receiving again.');
            // Imported receipts may already use this format. Allocate the next free suffix.
            $number = $data['version'] + 1;
            while (WorkspaceRead::table('receiving_records')->where('poId', $id)->where('deliveryReference', $data['deliveryReference'])->exists()) {
                $data['deliveryReference'] = $id.'-R'.str_pad((string) ++$number, 3, '0', STR_PAD_LEFT);
            }
            if ($data['receivedDate'] < substr($purchaseRequest->approved_at ?? $order->created, 0, 10)) {
                throw ValidationException::withMessages(['receivedDate' => 'Receiving date cannot precede approval.']);
            }
            $orderLines = WorkspaceRead::table('purchase_order_lines')->where('poId', $id)->orderBy('productId')->lockForUpdate()->get();
            abort_if($orderLines->pluck('productId')->duplicates()->isNotEmpty(), 409, 'This legacy PO has duplicate item lines and requires reconciliation before receiving.');
            abort_if($inspectionLots === null && $orderLines->contains(fn ($l) => $l->damageOutstanding !== null),422,'Use the Stock Receipt inspection form for this PO.');
            $receiptId = ReceivingNumber::next('RCV');
            DB::table('receiving_records')->insert(WorkspaceWrite::owned(['id' => $receiptId, 'poId' => $id]));
            $batch = $deliveryBatch ?? ReceivingNumber::next('BATCH');
            $receivedCents = 0;
            $replacementReasons = [];
            $damageTotal=0;
            foreach ($data['lines'] as $line) {
                $ordered = $orderLines->firstWhere('productId', $line['productId']);
                if (! $ordered) {
                    throw ValidationException::withMessages(['lines' => 'A delivered item does not belong to this PO.']);
                }
                $damage=(int)($line['damagedQty'] ?? 0);
                abort_if($line['qty']+$damage===0,422,'Enter an accepted or damaged quantity.');
                abort_if($damage && !trim($line['damageReason'] ?? ''),422,'Describe the damaged items.');
                abort_if($damage && $damage + $line['qty'] > ReceivingCarryover::remaining($ordered),422,'Damaged quantity exceeds the outstanding quantity.');
                $reserved=ReceivingCarryover::reserved($ordered->id);
                abort_if($reserved && $line['qty']>ReceivingCarryover::remaining($ordered)-$reserved,422,'These units are allocated to another PO. Receive them there or release the allocation first.');
                abort_if($ordered->resolvedQty && $line['qty']>ReceivingCarryover::remaining($ordered),422,'Some units were fulfilled on a later PO. Receive only the remaining balance.');
                $damageTotal+=$damage;
                $substitute = ! empty($line['substituteProductId']);
                $product = InventoryRules::product($line['substituteProductId'] ?? $line['productId'], 'lines');
                abort_unless(WorkspaceRead::table('products')->where('id', $product->id)->exists(), 422, 'Select an inventory item in this workspace.');
                if ($substitute) {
                    $replacementReasons[] = ucfirst($line['substitutionReason'] ?? '').' replacement';
                    $limit = (int) round((float) $ordered->unitCost * 100);
                    $actualCost = $line['unitCost'] ?? $product->unitPrice;
                    if ($product->id == $ordered->productId || empty($line['substitutionReason'])
                        || $line['qty'] > ReceivingCarryover::remaining($ordered)
                        || (int) round((float) $actualCost * 100) > $limit
                        || (int) round((float) $product->unitPrice * 100) > $limit
) {
                        throw ValidationException::withMessages(['lines' => 'Select an equal-or-lower-cost replacement, provide its missing/damaged reason, and receive only the outstanding quantity.']);
                    }
                }
                if ($ordered->unit && $ordered->unit !== ($product->stockUnit ?: $product->unit)) {
                    throw ValidationException::withMessages(['lines' => 'The inventory unit has changed since approval. Reconcile the unit before receiving.']);
                }
                $after = (int) $product->stock + $line['qty'];
                $received = (int) $ordered->deliveredQty + $line['qty'];
                if ($after > 2147483647 || $received > 2147483647) {
                    throw ValidationException::withMessages(['lines' => 'Resulting stock exceeds the supported quantity.']);
                }
                if ($received > $ordered->orderedQty && ! trim($data['notes'] ?? '')) {
                    throw ValidationException::withMessages(['notes' => 'Explain the excess delivery before posting it.']);
                }
                $cost = (float) ($line['unitCost'] ?? ($substitute ? $product->unitPrice : $ordered->unitCost));
                PurchaseBudget::checkLine($ordered, InventoryRules::lineTotal($line['qty'],$cost));
                $carried=ReceivingCarryover::resolve($ordered,$line['qty'],$cost,$receiptId);
                $receivedCents += (int) round(InventoryRules::lineTotal($line['qty']-$carried, $cost) * 100);
                $previousInspection=WorkspaceRead::table('receiving_inspections')->where('orderLine',$ordered->id)->orderByDesc('id')->first();
                $previousNote=$line['qty']>0 && $previousInspection && ($previousInspection->missing>0 || $previousInspection->damaged>0)
                    ? '; Follow-up for '.implode(' and ',array_filter([$previousInspection->missing>0?'missing items':null,$previousInspection->damaged>0?'damaged items':null])).' from previous delivery '.$previousInspection->receiptId.' under original PO '.$id : '';
                $line['batchNumber']=$line['qty']>0?$batch:null; $line['lotNumber']=$line['batchNumber'];
                $lots = $inspectionLots[$ordered->productId] ?? [['quantity'=>$line['qty'],'batchNumber'=>$line['batchNumber'],'expiryDate'=>$line['expiryDate'] ?? null,'manufacturedDate'=>$line['manufacturedDate'] ?? null,'supplierLot'=>$line['lotNumber']]];
                if ($line['qty']>0) {
                FifoInventory::opening($product->id, (int) $product->stock);
                foreach ($lots as $lot) FifoInventory::receive($product->id, $lot['quantity'], $cost, $data['receivedDate'], $receiptId, $order->supplierId, 'purchase_receiving', $lot['batchNumber'], $lot['expiryDate'] ?? null, $lot['manufacturedDate'] ?? null, $lot['supplierLot'] ?? null, $lot['physicalLotId'] ?? null);
                // The selling price is set only in Inventory, so receiving updates stock and unit cost.
                WorkspaceRead::table('products')->where('id', $product->id)->update(['stock' => $after, 'unitPrice' => $cost]);
                if ((float) $product->unitPrice !== $cost) {
                    InventoryRules::audit($request->user()->name, 'Unit cost set on receipt', (string) $product->id,
                        json_encode(['unitPrice' => $product->unitPrice]),
                        json_encode(['unitPrice' => $cost, 'receiptId' => $receiptId]));
                }
                StockMovement::record($product->id, $product->stock, $after, 'purchase_receiving', $receiptId, $request->user());
                }
                WorkspaceRead::table('purchase_order_lines')->where('id', $ordered->id)->update(['deliveredQty' => $received]);
                $ordered->deliveredQty = $received;
                foreach ($lots ?: [['quantity'=>0,'batchNumber'=>null]] as $lot) DB::table('receiving_record_lines')->insert(WorkspaceWrite::owned([
                    'receivingId' => $receiptId, 'productId' => $product->id, 'poQty' => $ordered->orderedQty,
                    'deliveredQty' => $lot['quantity'], 'name' => $product->name, 'category' => $product->category,
                    'unit' => $ordered->unit ?? ($product->stockUnit ?: $product->unit), 'conditionText' => ($substitute ? ucfirst($line['substitutionReason']).' replacement for product #'.$ordered->productId.' ('.$ordered->name.')' : ($damage ? 'Damaged units returned, not received: '.$damage : 'Accepted')), 'followupNote' => ltrim($previousNote, '; ') ?: null,
                    'originalProductId'=>$ordered->productId, 'physicalLotId'=>$lot['physicalLotId'] ?? null, 'internalBatch' => $lot['batchNumber'], 'unitCost' => $cost, 'batchNumber' => $lot['batchNumber'] ?? null, 'expiryDate' => $lot['expiryDate'] ?? null,
                    'manufacturedDate' => $lot['manufacturedDate'] ?? null,
                    'lotNumber' => $lot['supplierLot'] ?? null,
                ]));
            }
            $matches = $orderLines->every(fn ($line) => (int) $line->deliveredQty + (int)$line->resolvedQty === (int) $line->orderedQty);
            $short = $orderLines->contains(fn ($line) => $line->deliveredQty + $line->resolvedQty < $line->orderedQty);
            // Snapshot every PO line, including items absent from this delivery.
            // Later deliveries must not rewrite this inspection's missing quantities.
            $inspection = $orderLines->map(function ($line) use ($data, $inspectionLots) {
                $input=collect($data['lines'])->firstWhere('productId',$line->productId);
                $damaged=(int)($input['damagedQty'] ?? 0);
                return [
                    'productId'=>$line->productId, 'name'=>$line->name, 'unit'=>$line->unit,
                    'ordered'=>(int)$line->orderedQty, 'received'=>(int)$line->deliveredQty,
                    'outstanding'=>ReceivingCarryover::remaining($line),
                    'missing'=>max(0,ReceivingCarryover::remaining($line)-($inspectionLots !== null ? (int)$line->damageOutstanding : $damaged)),
                    'damageDue'=>$inspectionLots !== null ? (int)$line->damageOutstanding : $damaged,
                    'damaged'=>$damaged, 'damageReason'=>$input['damageReason'] ?? null,
                    'excess'=>max(0,(int)$line->deliveredQty-(int)$line->orderedQty),
                ];
            })->values()->all();
            foreach ($orderLines as $item) {
                $input=collect($data['lines'])->firstWhere('productId',$item->productId);
                DB::table('receiving_inspections')->insert(WorkspaceWrite::owned(['receiptId'=>$receiptId,'poId'=>$id,'orderLine'=>$item->id,'productId'=>$item->productId,'accepted'=>$input['qty'] ?? 0,'damaged'=>$input['damagedQty'] ?? 0,'missing'=>max(0,ReceivingCarryover::remaining($item)-($inspectionLots !== null ? (int)$item->damageOutstanding : ($input['damagedQty'] ?? 0))),'newMissing'=>max(0,ReceivingCarryover::remaining($item)-($inspectionLots !== null ? (int)$item->damageOutstanding : ($input['damagedQty'] ?? 0))-(int)WorkspaceRead::table('receiving_carryovers')->where('targetLine',$item->id)->selectRaw('COALESCE(SUM(quantity-receivedQty-releasedQty),0) as qty')->value('qty')),'damageReason'=>$input['damageReason'] ?? null,'created_at'=>now()]));
            }
            $remarks = ReceivingRemarks::forReceipt((object) ['inspection'=>$inspection, 'outcome'=>$data['notes'] ?? '']);
            $status = $short ? 'Partially Received' : 'Fully Received';
            $deliveredValue = ((int) round((float) $order->deliveredValue * 100) + $receivedCents) / 100;
            if ($deliveredValue > 9999999999.99) {
                throw ValidationException::withMessages(['lines' => 'Received value exceeds the supported amount.']);
            }
            PurchaseBudget::check($order, $deliveredValue);
            WorkspaceRead::table('receiving_records')->where('id', $receiptId)->update([
                'deliveryBatch' => $batch, 'id' => $receiptId, 'poId' => $id, 'date' => $data['receivedDate'], 'received_at' => now(),
                'deliveryStatus' => 'Completed', 'discrepancy' => ! $matches || $damageTotal>0 || count($replacementReasons) > 0, 'discrepancyType' => implode('; ', array_unique(array_filter([collect($inspection)->sum('missing')>0 ? 'Missing items' : ($matches || $short ? null : 'Quantity difference'), $damageTotal?'Damaged items':null, ...$replacementReasons]))) ?: null,
                'inspection' => json_encode($inspection),
                'outcome' => $data['notes'] ?? '', 'adminApproval' => 'Posted by Manager', 'barcodeAssignment' => 'Existing inventory barcode',
                'idempotencyKey' => $data['idempotencyKey'], 'deliveryReference' => $data['deliveryReference'], 'payloadHash' => $hash,
                ...(\App\Services\SupplierAccounts::ready() ? ['paymentDueDate' => $data['paymentDueDate'] ?? null, 'supplierDocument' => $data['supplierDocument'] ?? null] : []),
                'receivedById' => $request->user()->id, 'receivedByRole' => $request->user()->role, 'receivedBy' => $request->user()->name,
                'supplierName' => $order->supplierName ?? WorkspaceRead::table('suppliers')->where('id', $order->supplierId)->value('name'),
            ]);
            $receiptIds = WorkspaceRead::table('receiving_records')->where('poId', $id)->pluck('id')->all();
            WorkspaceRead::table('purchase_orders')->where('id', $id)->update([
                'status' => $status, 'receivingVersion' => $order->receivingVersion + 1, 'received_at' => now(),
                'receivingRecordIds' => json_encode($receiptIds), 'deliveredValue' => $deliveredValue,
                'outstandingValue' => max(0, PurchaseBudget::limit($order) - $deliveredValue),
            ]);
            WorkspaceRead::table('item_requests')->where('id', $order->itemRequestId)->update(['status' => $status]);
            InventoryRules::audit($request->user()->name, 'Received purchase delivery', $id, $order->status, json_encode(['receiptId' => $receiptId, 'status' => $status, 'lines' => $data['lines']]));
            $approver = WorkflowNotifications::owner($purchaseRequest->approvedById ?? $order->createdById, $purchaseRequest->approvedByRole ?? $order->createdByRole);
            WorkflowNotifications::send([
                ...($approver ? [$approver] : WorkflowNotifications::reviewers()),
                WorkflowNotifications::owner($purchaseRequest->requestedById, $purchaseRequest->requestedByRole), $request->user(),
            ], $request->user(), 'Stock received', 'PO '.$id.': '.$status.'. Receipt '.$data['deliveryReference'].' recorded by '.$request->user()->name.'. Remarks: '.$remarks, 'receiving', $id);

            return response()->json(['message' => 'Receipt posted under '.$id.'. PO: '.$status.'. Only accepted quantities were added to inventory. Remarks: '.$remarks, 'id' => $receiptId, 'poId' => $id, 'status' => $status, 'remarks'=>$remarks, 'inspection' => $inspection], 201);
        }, 3);
    }

    private function syncSupplierCategories(int $supplierId, array $categories): void
    {
        WorkspaceRead::table('supplier_categories')->where('supplierId', $supplierId)->delete();
        foreach ($categories as $name) DB::table('supplier_categories')->insert(WorkspaceWrite::owned(['supplierId' => $supplierId, 'category' => $name, 'created_at' => now()]));
    }

    public function supplier(Request $request, ?string $id = null)
    {
        InventoryRules::authorize($request);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:160'], 'contact' => ['nullable', 'string', 'max:120'],
            'phone' => ['nullable', 'string', 'max:40'], 'email' => ['nullable', 'email', 'max:160'],
            'address' => ['nullable', 'string', 'max:255'],
            'products'=>['sometimes','array','max:500'], 'products.*.productId'=>['required','integer','distinct'], 'products.*.costPrice'=>['required',...InventoryRules::moneyRules()], 'products.*.preferred'=>['required','boolean'],
            'categories'=>['sometimes','array','max:100'], 'categories.*'=>['required','string','max:100','distinct'],
            'category'=>['nullable','string','max:100'], 'notes'=>['nullable','string','max:2000'],
        ]);

        return DB::transaction(function () use ($request, $data, $id) {
            InventoryRules::lockActor($request);
            $sequence = DB::table('inventory_sequences')->where('name', 'suppliers')->lockForUpdate()->first();
            if ($id !== null) abort_unless(WorkspaceRead::table('suppliers')->where('id',$id)->lockForUpdate()->exists(),404);
            $data['name'] = trim($data['name']);
            if (! $data['name'] || WorkspaceRead::table('suppliers')->when($id !== null, fn($q)=>$q->where('id','!=',$id))->whereRaw('LOWER(TRIM(name)) = ?', [Str::lower($data['name'])])->exists()) {
                throw ValidationException::withMessages(['name' => 'Enter a unique supplier name.']);
            }
            $products = $data['products'] ?? null; unset($data['products']);
            $categories = isset($data['categories']) ? array_values(array_unique(array_map('trim', $data['categories']))) : null; unset($data['categories']);
            if ($categories !== null) foreach ($categories as $name) abort_unless(WorkspaceRead::table('categories')->where('name', $name)->exists(), 422, 'Choose a category from the category list.');
            if ($products !== null) foreach ($products as $product) InventoryRules::product($product['productId'], 'products');
            if ($id !== null) {
                if ($products !== null) {
                    WorkspaceRead::table('supplier_products')->where('supplierId',$id)->delete();
                    foreach ($products as $product) DB::table('supplier_products')->insert(WorkspaceWrite::owned(['supplierId'=>(int)$id]+$product));
                }
                if ($categories !== null) $this->syncSupplierCategories((int) $id, $categories);
                WorkspaceRead::table('suppliers')->where('id',$id)->update($data);
                InventoryRules::audit($request->user()->name,'Updated supplier',$id,null,json_encode($data));
                return response()->json(['message'=>'Supplier updated.','supplier'=>WorkspaceRead::table('suppliers')->where('id',$id)->first()]);
            }
            $id = max((int) $sequence->lastValue, (int) DB::table('suppliers')->max('id')) + 1;
            DB::table('inventory_sequences')->where('name', 'suppliers')->update(['lastValue' => $id]);
            DB::table('suppliers')->insert(WorkspaceWrite::owned($data + ['id' => $id, 'status' => 'Active', 'callbackLog' => '[]']));
            if ($products !== null) foreach ($products as $product) DB::table('supplier_products')->insert(WorkspaceWrite::owned(['supplierId'=>$id]+$product));
            if ($categories !== null) $this->syncSupplierCategories($id, $categories);
            InventoryRules::audit($request->user()->name, 'Created supplier', (string) $id, null, json_encode($data));

            return response()->json(['message' => 'Supplier created.', 'supplier' => $data + ['id' => $id, 'status' => 'Active']], 201);
        }, 3);
    }

    public function receiptReport(Request $request, string $id)
    {
        $receipt = \App\Services\WorkspaceRead::table('receiving_records')->where('id', $id)->first();
        abort_unless($receipt, 404);
        $request->query->set('receipt', $id);
        return $this->report($request, $receipt->poId);
    }

    public function supplierOrder(Request $request, string $id)
    {
        $order = \App\Services\WorkspaceRead::table('purchase_orders')->where('id', $id)->first();
        abort_unless($order, 404);
        $supplier = \App\Services\WorkspaceRead::table('suppliers')->where('id', $order->supplierId)->first();
        $lines = \App\Services\WorkspaceRead::table('purchase_order_lines')->where('poId', $id)->get();
        return response()->view('supplier-order', compact('order', 'supplier', 'lines'))->header('Cache-Control', 'private, no-store');
    }

    public function report(Request $request, string $id)
    {
        InventoryRules::authorize($request);
        $order = \App\Services\WorkspaceRead::table('purchase_orders')->where('id', $id)->first();
        abort_unless($order, 404);
        $purchase = \App\Services\WorkspaceRead::table('item_requests')->where('id', $order->itemRequestId)->first();
        $supplier = \App\Services\WorkspaceRead::table('suppliers')->where('id', $order->supplierId)->first();
        $lines = \App\Services\WorkspaceRead::table('purchase_order_lines')->where('poId', $id)->orderBy('id')->get();
        $receipts = \App\Services\WorkspaceRead::table('receiving_records')->where('poId', $id)->when($request->filled('receipt'), fn ($q) => $q->where('id', $request->input('receipt')))->orderBy('received_at')->orderBy('id')->get();
        $receiptLines = \App\Services\WorkspaceRead::table('receiving_record_lines')->whereIn('receivingId', $receipts->pluck('id'))->get()->groupBy('receivingId');
        $batchDetails=\App\Services\WorkspaceRead::table('inventory_batches')->whereIn('receiptId',$receipts->pluck('id'))->get()->keyBy(fn($b)=>$b->receiptId.'|'.$b->productId.'|'.$b->batchNumber);
        foreach($receiptLines as $group) foreach($group as $line) {
            $line->manufacturer=$batchDetails->get($line->receivingId.'|'.$line->productId.'|'.$line->batchNumber)?->manufacturer;
        }
        $supplierContacts = \App\Services\WorkspaceRead::table('supplier_contacts')->whereIn('receiptId', $receipts->pluck('id'))->orderBy('id')->get()->groupBy('receiptId');

        $sharedReceipts=\App\Services\WorkspaceRead::table('receiving_records')->whereIn('deliveryBatch',$receipts->pluck('deliveryBatch')->filter())->get()->groupBy('deliveryBatch');
        $budgetRequests=\App\Services\WorkspaceRead::table('purchase_budget_requests')->where('poId',$id)->orderBy('id')->get();
        $receivingLimit=PurchaseBudget::limit($order);
        $carryovers=\App\Services\WorkspaceRead::table('receiving_carryovers')->where(fn ($q) => $q->where('sourcePo',$id)->orWhere('targetPo',$id))->get();
        $resolutions=\App\Services\WorkspaceRead::table('receiving_carryover_resolutions')->whereIn('carryoverId',$carryovers->pluck('id'))->get();
        return response()->view('purchase-report', compact('sharedReceipts','budgetRequests','receivingLimit','carryovers','resolutions','order', 'purchase', 'supplier', 'lines', 'receipts', 'receiptLines', 'supplierContacts'))->header('Cache-Control', 'private, no-store');
    }
}

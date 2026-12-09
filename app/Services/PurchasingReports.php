<?php

namespace App\Services;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class PurchasingReports
{
    public const TYPES = ['orders', 'purchase_orders', 'outstanding_orders', 'purchases', 'supplier_book', 'payables'];

    public static function data(Request $request): array
    {
        $type = $request->input('type');
        $titles = ['orders'=>'Purchase Orders', 'purchase_orders'=>'Received Purchase Items', 'outstanding_orders'=>'Outstanding Deliveries', 'purchases'=>'Purchase Receipt Detail', 'supplier_book'=>'Supplier Book', 'payables'=>'Supplier Balance'];
        $title = $titles[$type];
        $moneyKeys = ['unitCost','amount','receivedValue','payments','credits','balance','debit','credit'];
        $numericKeys = array_merge($moneyKeys, ['orderedQty','deliveredQty','resolvedQty','outstandingQty','quantity','missingQty','damagedQty']);
        $note = 'Accepted stock is treated as paid on receipt. Supplier Balance represents goods owed for receiving shortages and damage.';
        $labels = ['Type'=>$title];
        $dateColumn = 'date';
        if (in_array($type, ['outstanding_orders', 'orders'])) {
            $incoming = WorkspaceRead::table('receiving_carryovers')->select('targetLine')->selectRaw('SUM(quantity-receivedQty-releasedQty) as incomingQty')->groupBy('targetLine');
            $query = WorkspaceRead::table('purchase_order_lines as l')->joinSub(WorkspaceRead::table('purchase_orders'), 'po','po.id','=','l.poId')
                ->leftJoinSub(WorkspaceRead::table('item_requests'), 'req','req.id','=','po.itemRequestId')->leftJoinSub(WorkspaceRead::table('products'), 'p','p.id','=','l.productId')
                ->leftJoinSub($incoming, 'carry', 'carry.targetLine', '=', 'l.id')
                ->selectRaw('COALESCE(carry.incomingQty, 0) as incomingQty')->addSelect('l.*','po.created as date','po.supplierId','po.supplierName as supplier','po.status','po.expectedDeliveryDate','po.supplierSentDate','po.supplierSentVia','req.requestedBy as manager','p.brandId','p.subcategoryId');
            self::filterLines($query, $request, 'po.created', 'req.requestedBy');
            $rows = $query->get();
            foreach ($rows as $row) {
                $row->reportPo = $row->poId;
                $row->outstandingQty = max(0, ReceivingCarryover::remaining($row) - (int) $row->incomingQty);
                $row->remarks = $row->status === 'Cancelled' ? 'Outstanding quantities cancelled' : ($row->outstandingQty > 0 ? ($row->expectedDeliveryDate && $row->expectedDeliveryDate < now()->toDateString() ? 'Delivery overdue' : 'Awaiting remaining goods') : 'No outstanding quantity');
            }
            if ($type === 'outstanding_orders') $rows = $rows->filter(fn ($r) => $r->outstandingQty > 0 && !in_array($r->status, ['Cancelled','Closed']));
            if ($type === 'orders' && $request->filled('status')) { $rows = $rows->filter(fn ($r) => $r->status === $request->input('status'))->values(); $labels['Status']=$request->input('status'); }
            $columns = ['PO No.'=>'reportPo','Order Date'=>'date','Supplier'=>'supplier','Requested By'=>'manager','Expected Delivery'=>'expectedDeliveryDate','Product ID'=>'productId','Product Name'=>'name','Stock Unit'=>'unit','Ordered Qty'=>'orderedQty','Accepted Here'=>'deliveredQty','Resolved on Linked PO'=>'resolvedQty','Outstanding Qty'=>'outstandingQty','Unit Cost (₱)'=>'unitCost','Delivery Remarks'=>'remarks'];
            if ($type === 'orders') { unset($columns['Product ID'], $columns['Resolved on Linked PO'], $columns['Delivery Remarks']); $columns += ['Order Status'=>'status','Delivery Remarks'=>'remarks']; }
            $note .= ' Date filters use order date. Outstanding quantities exclude incoming legacy carryover copies to avoid counting the same obligation twice.';
        } elseif (in_array($type, ['purchase_orders', 'purchases'])) {
            $query = WorkspaceRead::table('receiving_record_lines as l')->joinSub(WorkspaceRead::table('receiving_records'), 'r','r.id','=','l.receivingId')->joinSub(WorkspaceRead::table('purchase_orders'), 'po','po.id','=','r.poId')
                ->leftJoinSub(WorkspaceRead::table('products'), 'p','p.id','=','l.productId')->select(['l.*','r.date','r.poId as reportPo','r.supplierName as supplier','po.supplierId','r.receivedBy as manager','r.supplierDocument','r.deliveryBatch','r.inspection','r.outcome','p.brandId','p.subcategoryId']);
            self::filterLines($query, $request, 'r.date', 'r.receivedBy');
            $rows = $query->get();
            foreach ($rows as $row) { $row->batch = $row->deliveryBatch ?: ($row->internalBatch ?: $row->batchNumber); $row->amount = round($row->deliveredQty * ($row->unitCost ?? 0), 2); $row->remarks = ReceivingRemarks::forReceipt($row); if (self::generatedReference($row->supplierDocument)) $row->supplierDocument = null; }
            $columns = ['Receipt Date'=>'date','PO No.'=>'reportPo','Receiving No.'=>'receivingId','Supplier Document'=>'supplierDocument','Supplier'=>'supplier','Received By'=>'manager','Product ID'=>'productId','Product Name'=>'name','Stock Unit'=>'unit','Accepted Qty'=>'deliveredQty','Unit Cost (₱)'=>'unitCost','Received Value (₱)'=>'amount','Batch'=>'batchNumber','Inspection Remarks'=>'remarks'];
            if ($type === 'purchase_orders') {
                $columns = ['PO No.'=>'reportPo','Batch'=>'batch','Receiving No.'=>'receivingId','Product ID'=>'productId','Product Name'=>'name','Stock Unit'=>'unit','Received Qty'=>'deliveredQty','Unit Cost (₱)'=>'unitCost','Total Cost (₱)'=>'amount','Supplier'=>'supplier','Received By'=>'manager','Date Received'=>'date','Inspection Remarks'=>'remarks'];
            }
            if ($request->filled('batch')) { $rows = $rows->filter(fn ($r) => stripos((string) $r->batch, $request->input('batch')) !== false); $labels['Batch']=$request->input('batch'); }
            $note .= ' Date filters use receipt date. Each delivery is listed separately, including later receipts on the same PO.';
        } else {
            $receipts = SupplierAccounts::receipts()->get()->map(fn ($r)=>SupplierAccounts::describe($r));
            if ($type === 'payables') {
                $rows = SupplierAccounts::balances();
                $columns = ['Supplier Name'=>'supplier','PO No.'=>'reportPo','Receipt Date'=>'date','Product Name'=>'name','Missing Qty'=>'missingQty','Damaged Qty'=>'damagedQty','Stock Unit'=>'unit','Unit Cost (₱)'=>'unitCost','Supplier Balance (₱)'=>'balance','Status'=>'status','Remarks'=>'remarks'];
                $note .= ' Current obligations at original PO cost, excluding duplicate carryovers. Date filters select initial receipt dates. Unknown ownership or costs must be reviewed; unknown values are not zero.';
            } else {
                $rows = collect();
                $settlements = WorkspaceRead::table('supplier_settlements')->orderBy('id')->get()->groupBy('receiptId');
                foreach ($receipts as $r) {
                    $base = ['reportPo'=>$r->poId,'receiptId'=>$r->id,'supplierId'=>$r->supplierId,'supplier'=>$r->supplierName];
                    $rows->push((object) ($base + ['date'=>$r->date,'kind'=>'Purchase receipt','reference'=>self::generatedReference($r->supplierDocument) ? $r->id : ($r->supplierDocument ?: $r->id),'manager'=>$r->receivedBy,'debit'=>(float)$r->receivedValue,'credit'=>0,'remarks'=>$r->accountRemark === 'Review legacy costs / payments' ? $r->accountRemark : $r->remarks]));
                    foreach ($settlements->get($r->id, collect()) as $entry) $rows->push((object) ($base + ['date'=>$entry->date,'kind'=>$entry->kind,'reference'=>$entry->reference,'manager'=>$entry->actor,'debit'=>0,'credit'=>$entry->voidedAt ? 0 : (float)$entry->amount,'remarks'=>$entry->voidedAt ? 'Voided: '.$entry->voidReason : $entry->notes]));
                }
                $columns = ['Supplier Name'=>'supplier','PO No.'=>'reportPo','Receiving No.'=>'receiptId','Type'=>'kind','Entry Date'=>'date','Recorded By'=>'manager','Purchase Value (₱)'=>'debit','Historical Payment / Credit (₱)'=>'credit','Remarks'=>'remarks'];
                $note .= ' Date filters select entry dates. Period debits minus credits are period activity, not the closing balance; use Supplier Balance for goods owed by suppliers. Voided entries remain visible with zero effect.';
            }
        }
        foreach (['supplierId','productId','category','brandId','subcategoryId','manager'] as $key) {
            if ($request->filled($key)) $rows = $rows->filter(fn ($r)=>(string)($r->$key ?? '') === (string)$request->input($key));
        }
        foreach (['from','to'] as $key) if ($request->filled($key)) { $value=$request->input($key); $rows=$rows->filter(fn ($r)=>$key==='from' ? $r->date >= $value : substr($r->date,0,10) <= $value); $labels[$key==='from'?'From':'To']=$value; }
        if ($request->filled('supplierId')) $labels['Supplier']=WorkspaceRead::table('suppliers')->where('id',$request->input('supplierId'))->value('name');
        if ($request->filled('manager')) $labels['Recorded / Requested By']=$request->input('manager');
        foreach (['category'=>'Category','productId'=>'Product ID','brandId'=>'Brand ID','subcategoryId'=>'Item Group ID'] as $key=>$label) if ($request->filled($key)) $labels[$label]=$request->input($key);
        $rows=$rows->sortByDesc('date')->values();
        $summary=['Records'=>number_format($rows->count())];
        if (in_array($type, ['purchase_orders','purchases'])) $summary['Accepted purchases (₱)']=number_format($rows->sum('amount'),2);
        if ($type==='payables') {
            $summary['Supplier balance (₱)']=number_format($rows->sum('balance'),2);
            $summary['Items needing review']=number_format($rows->where('status','Needs Review')->count());
        }
        if ($type==='supplier_book') { $summary['Period purchases (₱)']=number_format($rows->sum('debit'),2); $summary['Period payments / credits (₱)']=number_format($rows->sum('credit'),2); }
        $preparedBy=$request->user()->name;
        $generated=now()->timezone('Asia/Manila')->format('Y-m-d H:i:s').' Asia/Manila';
        return compact('title','columns','rows','note','labels','summary','moneyKeys','numericKeys','preparedBy','generated');
    }
    private static function generatedReference(?string $value): bool
    {
        return (bool) preg_match('/^REF-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i', (string) $value);
    }

    private static function filterLines($query, Request $request, string $date, string $manager): void
    {
        foreach (['supplierId'=>'po.supplierId','productId'=>'l.productId','category'=>'l.category','brandId'=>'p.brandId','subcategoryId'=>'p.subcategoryId','manager'=>$manager] as $key=>$column) {
            if ($request->filled($key)) $query->where($column, $request->input($key));
        }
        if ($request->filled('from')) $query->where($date, '>=', $request->input('from'));
        if ($request->filled('to')) $query->where($date, '<', \Carbon\CarbonImmutable::parse($request->input('to'))->addDay()->toDateString());
    }

}

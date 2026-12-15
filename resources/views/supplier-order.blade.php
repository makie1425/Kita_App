<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Purchase Order {{ $order->id }}</title><style>body{font:14px Arial;color:#172033;max-width:1000px;margin:30px auto;padding:20px}h1{color:#1747e8}table{border-collapse:collapse;width:100%;margin:24px 0}th,td{padding:10px;border:1px solid #ccd4df;text-align:left}th{background:#eef3fa}.scroll{overflow:auto}button{padding:10px}@media print{button{display:none}.scroll{overflow:visible}thead{display:table-header-group}}</style>@include('reports.print-style')
</head><body>
@include('reports.print-back')
<h1>KITA / Purchase Order</h1><h2>{{ $order->id }}</h2>
<p>Order date: {{ $order->created }}<br>Expected delivery: {{ ($order->expectedDeliveryDate ?? null) ?: 'To be agreed' }}</p>
<p><strong>Supplier:</strong> {{ $order->supplierName ?? $supplier?->name }}<br>{{ $supplier?->address }}<br>{{ $supplier?->contact }} {{ $supplier?->phone }}</p>

<div class="scroll"><table><thead><tr><th>Product ID</th><th>Product Name</th><th>Stock Unit</th><th>Ordered Qty</th><th>Unit Cost (&#8369;)</th><th>Order Amount (&#8369;)</th></tr></thead><tbody>
@foreach($lines as $line)<tr><td>{{ $line->productId }}</td><td>{{ $line->name }}</td><td>{{ $line->unit }}</td><td>{{ $line->orderedQty }}</td><td>{{ number_format($line->unitCost,2) }}</td><td>{{ number_format($line->lineTotal,2) }}</td></tr>@endforeach
</tbody></table></div><p><strong>Total order amount: &#8369;{{ number_format($order->orderedValue,2) }}</strong></p>
<p><strong>Prepared by:</strong> {{ auth()->user()?->name ?? 'Not recorded' }}</p>
<p>Authorized signature: __________________________</p><p>Generated {{ now()->timezone('Asia/Manila')->format('Y-m-d H:i:s T') }}</p>
@include('reports.print-button', ['label' => 'Print Purchase Order'])
</body></html>

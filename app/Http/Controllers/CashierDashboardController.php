<?php

namespace App\Http\Controllers;

use App\Services\CashierShift;
use App\Services\TransactionNumber;
use App\Services\WorkspaceRead;
use Carbon\Carbon;
use Illuminate\Http\Request;

/** Today's numbers for the signed-in cashier: sales, voids and the cash left in the open drawer. */
class CashierDashboardController extends Controller
{
    private const SALE_STATUSES = ['Unused', 'Paid', 'Partially Refunded', 'Refunded'];

    public function __invoke(Request $request)
    {
        $data = $request->validate(['period' => 'nullable|in:daily,weekly,monthly,yearly', 'date' => 'nullable|date_format:Y-m-d|before_or_equal:today']);
        $user = $request->user();
        $period = $data['period'] ?? 'daily';
        $anchor = Carbon::parse($data['date'] ?? now()->toDateString())->startOfDay();
        [$from, $until] = match ($period) {
            'weekly' => [$anchor->copy()->startOfWeek(), $anchor->copy()->startOfWeek()->addWeek()],
            'monthly' => [$anchor->copy()->startOfMonth(), $anchor->copy()->startOfMonth()->addMonth()],
            'yearly' => [$anchor->copy()->startOfYear(), $anchor->copy()->startOfYear()->addYear()],
            default => [$anchor->copy(), $anchor->copy()->addDay()],
        };
        $last = $until->copy()->subDay();

        $sales = WorkspaceRead::table('transactions')->where('cashierId', $user->id)
            ->where('date', '>=', $from->toDateString())->where('date', '<', $until->toDateString())
            ->whereIn('status', self::SALE_STATUSES)->get(['uuid', 'date', 'total', 'refundedAmount']);
        $uuids = $sales->pluck('uuid')->all();
        $lines = $uuids ? WorkspaceRead::table('transaction_lines')->whereIn('transaction_uuid', $uuids)->get(['transaction_uuid', 'qty', 'refundedQty', 'created_at']) : collect();
        $firstSeen = $lines->groupBy('transaction_uuid')->map(fn ($rows) => $rows->min('created_at'));

        // One point per hour (daily), per day (weekly, monthly) or per month (yearly).
        $series = [];
        if ($period === 'daily') for ($i = 0; $i < 24; $i++) $series[sprintf('%02d', $i)] = ['label' => sprintf('%02d:00', $i), 'value' => 0.0];
        elseif ($period === 'yearly') for ($m = $from->copy(); $m < $until; $m->addMonth()) $series[$m->format('Y-m')] = ['label' => $m->format('M'), 'value' => 0.0];
        else for ($d = $from->copy(); $d < $until; $d->addDay()) $series[$d->toDateString()] = ['label' => $d->format('m-d'), 'value' => 0.0];
        foreach ($sales as $sale) {
            $key = match ($period) {
                'daily' => sprintf('%02d', isset($firstSeen[$sale->uuid]) ? (int) date('G', strtotime((string) $firstSeen[$sale->uuid])) : 0),
                'yearly' => substr((string) $sale->date, 0, 7),
                default => substr((string) $sale->date, 0, 10),
            };
            if (isset($series[$key])) $series[$key]['value'] += (float) $sale->total - (float) $sale->refundedAmount;
        }

        $voids = WorkspaceRead::table('transaction_approvals')->where('action', 'void')->where('requested_by', $user->id)
            ->where('created_at', '>=', $from->toDateTimeString())->where('created_at', '<', $until->toDateTimeString())->orderByDesc('id')->get(['transaction_uuid', 'reason', 'created_at']);
        $voidTotals = $voids->isEmpty() ? collect() : WorkspaceRead::table('transactions')->whereIn('uuid', $voids->pluck('transaction_uuid')->all())->pluck('total', 'uuid');
        $numbers = $voids->isEmpty() ? [] : TransactionNumber::map($voids->pluck('transaction_uuid')->all());

        $shift = CashierShift::active($request);

        return response()->json([
            'period' => $period,
            'date' => $anchor->toDateString(),
            'range' => $from->toDateString() === $last->toDateString() ? $from->toDateString() : $from->toDateString().' to '.$last->toDateString(),
            'sales' => [
                'count' => $sales->count(),
                'units' => (int) $lines->sum(fn ($l) => (int) $l->qty - (int) $l->refundedQty),
                'revenue' => round((float) $sales->sum(fn ($s) => (float) $s->total - (float) $s->refundedAmount), 2),
                'series' => array_values(array_map(fn ($p) => ['label' => $p['label'], 'value' => round($p['value'], 2)], $series)),
            ],
            'voids' => [
                'count' => $voids->count(),
                'amount' => round((float) $voids->sum(fn ($v) => (float) ($voidTotals[$v->transaction_uuid] ?? 0)), 2),
                'recent' => $voids->take(10)->map(fn ($v) => [
                    'transactionNumber' => $numbers[$v->transaction_uuid] ?? $v->transaction_uuid,
                    'time' => $period === 'daily' ? date('H:i', strtotime((string) $v->created_at)) : date('M j, H:i', strtotime((string) $v->created_at)),
                    'total' => (float) ($voidTotals[$v->transaction_uuid] ?? 0),
                    'reason' => $v->reason,
                ])->values()->all(),
            ],
            'cash' => ['open' => (bool) $shift, 'remaining' => $shift ? CashierShift::balance($shift) / 100 : null, 'openedAt' => $shift?->opened_at],
        ])->header('Cache-Control', 'private, no-store');
    }
}

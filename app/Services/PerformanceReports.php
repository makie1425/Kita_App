<?php

namespace App\Services;

use Carbon\CarbonImmutable;
use Illuminate\Http\Request;

/** Cashier and manager performance, counted per person over the chosen dates. */
class PerformanceReports
{
    public const TYPES = ['cashier_performance', 'manager_performance'];

    public static function data(Request $request): array
    {
        $type = $request->input('type');
        $from = $request->input('from');
        $to = $request->input('to');
        $between = function ($query, string $column) use ($from, $to) {
            if ($from) $query->where($column, '>=', $from);
            if ($to) $query->where($column, '<', CarbonImmutable::parse($to)->addDay()->toDateString());

            return $query;
        };
        $labels = ['Type' => $type === 'cashier_performance' ? 'Cashier Performance' : 'Manager Performance'];
        foreach (['from' => 'From', 'to' => 'To'] as $key => $label) if ($request->filled($key)) $labels[$label] = $request->input($key);

        if ($type === 'cashier_performance') {
            $title = 'Cashier Performance';
            $voided = WorkspaceRead::table('transaction_approvals')->where('action', 'void')->pluck('transaction_uuid')->flip();
            $sales = $between(WorkspaceRead::table('transactions'), 'date')->get(['uuid', 'cashierId', 'status', 'total', 'refundedAmount'])->groupBy('cashierId');
            $shifts = $between(WorkspaceRead::table('cashier_shifts'), 'opened_at')->get()->groupBy('cashier_id');
            $rows = WorkspaceRead::table('users')->where('role', 'cashier')->orderBy('name')->get(['id', 'name'])->map(function ($user) use ($sales, $shifts, $voided) {
                $mine = $sales->get($user->id, collect());
                $counted = $mine->reject(fn ($t) => isset($voided[$t->uuid]) || in_array($t->status, ['Cancelled', 'Payment Failed', 'Pending Payment'], true));
                $gross = round((float) $counted->sum('total'), 2);
                $refunded = round((float) $counted->sum('refundedAmount'), 2);
                $closed = $shifts->get($user->id, collect())->filter(fn ($s) => $s->closed_at && $s->counted_cash !== null && $s->expected_cash !== null);

                return (object) [
                    'cashier' => $user->name, 'transactions' => $counted->count(), 'gross' => $gross, 'refunded' => $refunded,
                    'net' => round($gross - $refunded, 2), 'average' => $counted->count() ? round($gross / $counted->count(), 2) : 0,
                    'voids' => $mine->filter(fn ($t) => isset($voided[$t->uuid]))->count(), 'shifts' => $shifts->get($user->id, collect())->count(),
                    'cashVariance' => round((float) $closed->sum(fn ($s) => $s->counted_cash - $s->expected_cash), 2),
                ];
            })->values();
            $columns = ['Cashier' => 'cashier', 'Transactions' => 'transactions', 'Gross Sales (₱)' => 'gross', 'Refunds (₱)' => 'refunded', 'Net Sales (₱)' => 'net', 'Average Sale (₱)' => 'average', 'Voided Sales' => 'voids', 'Shifts' => 'shifts', 'Cash Over / Short (₱)' => 'cashVariance'];
            $moneyKeys = ['gross', 'refunded', 'net', 'average', 'cashVariance'];
            $numericKeys = array_merge($moneyKeys, ['transactions', 'voids', 'shifts']);
            $note = 'Per cashier, by sale date and shift opening date. Transactions exclude voided, cancelled, failed and unpaid sales. Cash Over / Short is counted cash minus expected cash on closed shifts; a negative number means the drawer was short.';
            $summary = ['Cashiers' => number_format($rows->count()), 'Transactions' => number_format($rows->sum('transactions')), 'Net sales (₱)' => number_format($rows->sum('net'), 2), 'Cash over / short (₱)' => number_format($rows->sum('cashVariance'), 2)];
        } else {
            $title = 'Manager Performance';
            $approvals = $between(WorkspaceRead::table('transaction_approvals'), 'created_at')->get(['manager_id', 'action'])->groupBy('manager_id');
            $deliveries = $between(WorkspaceRead::table('receiving_records'), 'date')->get(['receivedById'])->groupBy('receivedById');
            $requests = $between(WorkspaceRead::table('item_requests'), 'dateRequested')->get(['requestedById'])->groupBy('requestedById');
            $events = $between(WorkspaceRead::table('inventory_events'), 'created_at')->get(['actor'])->groupBy('actor');
            $shiftChecks = $between(WorkspaceRead::table('audit_logs'), 'ts')->whereIn('action', ['Opened cash shift', 'Closed cash shift'])->get(['afterValue'])->groupBy('afterValue');
            $rows = WorkspaceRead::table('users')->where('role', 'manager')->orderBy('name')->get(['id', 'name'])->map(function ($user) use ($approvals, $deliveries, $requests, $events, $shiftChecks) {
                $mine = $approvals->get($user->id, collect());

                return (object) [
                    'manager' => $user->name, 'refunds' => $mine->where('action', 'refund')->count(), 'voids' => $mine->where('action', 'void')->count(),
                    'exchanges' => $mine->where('action', 'exchange')->count(), 'shiftApprovals' => $shiftChecks->get('Approved by '.$user->name, collect())->count(),
                    'requests' => $requests->get($user->id, collect())->count(), 'deliveries' => $deliveries->get($user->id, collect())->count(),
                    'stockActions' => $events->get($user->name, collect())->count(),
                ];
            })->values();
            $columns = ['Manager' => 'manager', 'Refunds Approved' => 'refunds', 'Voids Approved' => 'voids', 'Exchanges Approved' => 'exchanges', 'Shifts Approved' => 'shiftApprovals', 'Purchase Requests' => 'requests', 'Deliveries Received' => 'deliveries', 'Stock Actions Recorded' => 'stockActions'];
            $moneyKeys = [];
            $numericKeys = array_values($columns);
            array_shift($numericKeys);
            $note = 'Per manager, counted by the date of each action. Shifts Approved counts the cash drawer shifts a manager approved with their PIN since that was recorded; earlier ones are not included.';
            $summary = ['Managers' => number_format($rows->count()), 'Approvals' => number_format($rows->sum(fn ($r) => $r->refunds + $r->voids + $r->exchanges)), 'Deliveries received' => number_format($rows->sum('deliveries'))];
        }

        return [
            'title' => $title, 'columns' => $columns, 'rows' => $rows, 'note' => $note, 'labels' => $labels, 'summary' => $summary,
            'moneyKeys' => $moneyKeys, 'numericKeys' => $numericKeys, 'preparedBy' => $request->user()->name,
            'generated' => now()->timezone('Asia/Manila')->format('Y-m-d H:i:s').' Asia/Manila',
        ];
    }
}

<?php

namespace App\Http\Controllers;

use App\Services\TransactionNumber;
use App\Services\WorkspaceRead;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Activity log for supervisors: managers see cashiers, admins see managers and cashiers. */
class AuditLogController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $viewer = $request->user()->normalizedRole();
        $roles = $viewer === 'admin' ? ['manager', 'cashier'] : ['cashier'];
        abort_unless(in_array($viewer, ['manager', 'admin'], true), 403);
        $data = $request->validate(['from' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:today'], 'to' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:today', 'after_or_equal:from']]);

        // Audit rows store the actor's name, so match it to accounts of the roles this viewer may see.
        $names = WorkspaceRead::table('users')->whereIn('role', $roles)->pluck('name')->unique()->values()->all();
        $query = WorkspaceRead::table('audit_logs')->whereIn('user', $names ?: ['']);
        if (! empty($data['from'])) $query->where('ts', '>=', $data['from'].' 00:00:00');
        if (! empty($data['to'])) $query->where('ts', '<=', $data['to'].' 23:59:59');
        $rows = $query->orderByDesc('ts')->orderByDesc('id')->limit(1000)->get(['ts', 'user', 'action', 'record']);
        $numbers = TransactionNumber::map($rows->pluck('record')->filter()->unique()->all());

        return response()->json(['events' => $rows->map(function ($row) use ($numbers) {
            $record = $row->record === null || $row->record === '' ? '' : ($numbers[$row->record] ?? $row->record);
            return ['user' => $row->user, 'ts' => $row->ts, 'activity' => trim($row->action.($record !== '' ? ' — '.$record : ''))];
        })->all()]);
    }
}

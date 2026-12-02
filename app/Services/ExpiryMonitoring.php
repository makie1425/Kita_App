<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Support\Facades\DB;

class ExpiryMonitoring
{
    public static function days(): int
    {
        if (config('workspaces.enabled')) {
            $workspaceId = WorkspaceRead::id();
            return $workspaceId
                ? (int) (DB::table('workspace_expiry_settings')->where('workspace_id', $workspaceId)->value('days') ?? 30)
                : 30;
        }

        return (int) (DB::table('inventory_settings')->where('name', 'expiry_days')->value('value') ?? 30);
    }

    public static function batches(?int $days = null)
    {
        $days ??= PromotionEligibility::NEAR_DAYS;
        return WorkspaceRead::table('inventory_batches as b')->joinSub(WorkspaceRead::table('products'),'p', 'p.id', '=', 'b.productId')
            ->where('b.quantityRemaining', '>', 0)->where('b.recalled', false)
            ->whereNotNull('b.expiryDate')->where('b.expiryDate', '<=', now()->addDays($days)->toDateString())
            ->orderBy('b.expiryDate')->orderBy('b.id')
            ->get(['b.*', 'p.name', 'p.stockUnit']);
    }

    public static function notify(?User $recipient = null): int
    {
        $users = $recipient ? collect([$recipient]) : User::all();
        $users = $users->filter(fn ($u) => $u->isActive() && in_array($u->normalizedRole(), ['manager', 'admin', 'super_admin']));
        if (config('workspaces.enabled')) {
            $users = $users->filter(fn (User $user) => WorkspaceRead::forUser($user) !== null);
        }
        if ($users->isEmpty()) {
            return 0;
        }
        // The shared sequence lock serializes both polling and scheduled delivery.
        return DB::transaction(function () use ($users) {
            $sequenceQuery = DB::table('inventory_sequences')->where('name', 'notifications');
            // A busy notification allocator must not stall every browser poll.
            // The next poll/scheduled run will retry skipped expiry notifications.
            $sequence = DB::getDriverName() === 'mysql'
                ? $sequenceQuery->lock('FOR UPDATE SKIP LOCKED')->first()
                : $sequenceQuery->lockForUpdate()->first();
            if (!$sequence) return 0;
            $id = max((int) $sequence->lastValue, (int) DB::table('notifications')->max('id'));
            $count = 0;
            $groups = config('workspaces.enabled')
                ? $users->groupBy(fn (User $user) => WorkspaceRead::forUser($user))
                : collect(['legacy' => $users]);
            foreach ($groups as $workspace => $recipients) {
                $workspaceId = config('workspaces.enabled') ? (int) $workspace : null;
                $days = $workspaceId
                    ? (int) (DB::table('workspace_expiry_settings')->where('workspace_id', $workspaceId)->value('days') ?? 30)
                    : self::days();
                $batches = $workspaceId
                    ? DB::table('inventory_batches as b')->join('products as p', 'p.id', '=', 'b.productId')
                        ->where('b.workspace_id', $workspaceId)->where('p.workspace_id', $workspaceId)
                        ->where('b.quantityRemaining', '>', 0)->where('b.recalled', false)
                        ->whereNotNull('b.expiryDate')->where('b.expiryDate', '<=', now()->addDays($days)->toDateString())
                        ->orderBy('b.expiryDate')->orderBy('b.id')->get(['b.*', 'p.name'])
                    : self::batches($days);
                $pending = [];
                foreach ($batches as $batch) {
                    $expired = $batch->expiryDate <= now()->toDateString();
                    foreach ($recipients as $user) {
                        $key = implode(':', ['expiry', $workspaceId ?? 'legacy', $batch->id, $batch->expiryDate, $expired ? 'expired' : 'soon', $user->role, $user->id]);
                        $pending[$key] = [
                            'recipientId' => $user->id, 'recipientRole' => $user->role,
                            'type' => $expired ? 'Expired stock' : 'Stock expiring soon',
                            'message' => $batch->name.' / batch '.($batch->batchNumber ?: $batch->id).': '.$batch->quantityRemaining.' units, expiry '.$batch->expiryDate.'. '.($expired ? 'Blocked from sale. Arrange pull-out and disposal.' : 'Expires within '.$days.' days. Review this batch.'),
                            'priority' => $expired ? 'Critical' : 'Standard',
                            'screen' => $user->normalizedRole() === 'manager' ? 'mgrInventory' : null,
                            'recordId' => (string) $batch->id, 'created_at' => now(), 'deduplicationKey' => $key,
                            'workspace_id' => $workspaceId,
                        ];
                    }
                }
                // Check existing alerts in batches instead of one round trip per lot.
                // Keep the allocator lock until all new IDs have been persisted.
                foreach (array_chunk($pending, 300, true) as $chunk) {
                    $existing = array_flip(DB::table('notifications')
                        ->whereIn('deduplicationKey', array_keys($chunk))->pluck('deduplicationKey')->all());
                    $insert = [];
                    foreach ($chunk as $key => $notification) {
                        if (isset($existing[$key])) continue;
                        $insert[] = ['id' => ++$id] + $notification;
                    }
                    if ($insert) DB::table('notifications')->insert($insert);
                    $count += count($insert);
                }
            }
            DB::table('inventory_sequences')->where('name', 'notifications')->update(['lastValue' => $id]);

            return $count;
        });
    }
}

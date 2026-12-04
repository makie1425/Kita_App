<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Support\Collection;

/** Replaces internal identifiers in stored notifications with the labels shown elsewhere. */
class NotificationPresenter
{
    private const SALE = '/\b(?:TXN-[0-9a-f]{12,}|EX-[0-9A-HJKMNP-TV-Z]{26})\b/i';

    private const ADJUSTMENT = '/\bADJ-[0-9A-HJKMNP-TV-Z]{26}\b/i';

    private const ITEM_TYPES = ['Registered item', 'Updated item'];

    private const SALE_TYPES = ['Discount approved', 'Void approved', 'Exchange approved', 'Refund approved'];

    public static function present(Collection $items, User $user): Collection
    {
        preg_match_all(self::SALE, $items->pluck('message')->implode(' '), $sales);
        $numbers = TransactionNumber::map(array_unique($sales[0]));
        preg_match_all(self::ADJUSTMENT, $items->pluck('message')->implode(' '), $adjustments);
        $adjusted = WorkspaceRead::table('adjustments')->whereIn('id', $adjustments[0])->pluck('productId', 'id');
        $productIds = $items->whereIn('type', self::ITEM_TYPES)->pluck('recordId')->merge($adjusted->values())->filter()->unique();
        $records = WorkspaceRead::table('products')->whereIn('id', $productIds->all())->get()->keyBy('id');
        $products = $records
            ->map(fn ($product) => InventoryRules::productLabel($product));
        $manager = $user->normalizedRole() === 'manager';

        return $items->map(function ($item) use ($numbers, $adjusted, $records, $products, $manager) {
            $item->message = preg_replace_callback(self::SALE, fn ($m) => $numbers[$m[0]] ?? $m[0], $item->message);
            $item->message = preg_replace_callback(self::ADJUSTMENT, function ($m) use ($adjusted, $products) {
                $name = $products[$adjusted[$m[0]] ?? null] ?? null;

                return 'ADJ-…'.substr($m[0], -6).($name ? ' ('.$name.')' : '');
            }, $item->message);
            $item->subject = $item->search = null;
            if (in_array($item->type, self::ITEM_TYPES, true) && isset($products[$item->recordId])) {
                $item->subject = $products[$item->recordId];
                $item->search = $records[$item->recordId]->name;
                $item->message = $item->type.': '.$item->subject.'.';
            }
            if (in_array($item->type, self::SALE_TYPES, true)) {
                $item->subject = $numbers[$item->recordId] ?? null;
            }
            if ($manager && ! $item->screen && $item->subject) {
                $item->screen = in_array($item->type, self::ITEM_TYPES, true) ? 'mgrInventory' : 'admReports';
            }

            return $item;
        });
    }
}

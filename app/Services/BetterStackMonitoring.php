<?php

namespace App\Services;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Throwable;

class BetterStackMonitoring
{
    public function configured(): bool
    {
        return filled(config('monitoring.better_stack_monitor_id')) || filled(config('monitoring.better_stack_token'));
    }

    public function snapshot(): ?array
    {
        $id = (string) config('monitoring.better_stack_monitor_id');
        $token = (string) config('monitoring.better_stack_token');
        if (!ctype_digit($id) || $token === '') return null;

        try {
            // Cache only sanitized output, including failures; never cache provider credentials.
            $result = Cache::store('file')->remember('better-stack:'.hash('sha256', $id.$token), 60, function () use ($id, $token) {
                try {
                    $url = 'https://incidents.betterstack.com/api/v2/monitors/'.$id;
                    $client = Http::withToken($token)->acceptJson()->connectTimeout(3)->timeout(8)->withoutRedirecting();
                    $response = $client->get($url);
                    if (!$response->successful() || (string) $response->json('data.id') !== $id) return ['value'=>null];
                    $monitor = $response->json('data.attributes');
                    if (!is_array($monitor)) return ['value'=>null];
                    $checked = !empty($monitor['last_checked_at']) ? CarbonImmutable::parse($monitor['last_checked_at']) : null;
                    $frequency = max(30, (int) ($monitor['effective_check_frequency'] ?? $monitor['check_frequency'] ?? 180));
                    $age = $checked ? now()->timestamp - $checked->timestamp : null;
                    $fresh = $age !== null && $age >= 0 && $age <= $frequency * 2 + 60;
                    $status = $fresh ? match ($monitor['status'] ?? '') {
                        'up'=>'Operational', 'down'=>'Down', 'validating'=>'Recovering', default=>'Unavailable',
                    } : 'Unavailable';
                    $value = ['status'=>$status, 'observed_at'=>$checked?->toIso8601String(),
                        'uptime_percentage'=>null, 'downtime_seconds'=>null, 'uptime_seconds'=>null,
                        'window'=>'Better Stack: today since 8:00 AM Manila (00:00 UTC)', 'source'=>'Better Stack'];
                    // Today = since midnight in the app timezone (Manila). The SLA endpoint only takes whole UTC days,
                    // so downtime is summed from the incident list, clipped to today. If that list cannot be read,
                    // fall back to the UTC-day SLA figures.
                    $start = now()->startOfDay();
                    $downtime = $this->downtimeToday($client, $id, $start);
                    if ($downtime !== null) {
                        $elapsed = max(1, now()->timestamp - $start->timestamp);
                        $down = min($elapsed, $downtime);
                        $value['window'] = 'Better Stack: today since 12:00 AM';
                        $value['downtime_seconds'] = $down;
                        $value['uptime_seconds'] = $elapsed - $down;
                        $value['uptime_percentage'] = round(($elapsed - $down) / $elapsed * 100, 4);
                        return ['value'=>$value];
                    }
                    $day = now()->utc()->toDateString();
                    $sla = $client->get($url.'/sla', ['from'=>$day, 'to'=>$day]);
                    if ($sla->successful() && (string) $sla->json('data.id') === $id) {
                        $percentage = $sla->json('data.attributes.availability');
                        $down = $sla->json('data.attributes.total_downtime');
                        if (is_numeric($percentage) && $percentage >= 0 && $percentage <= 100) $value['uptime_percentage'] = (float) $percentage;
                        if (is_numeric($down) && $down >= 0) {
                            $value['downtime_seconds'] = (int) $down;
                            $elapsed = now()->timestamp - now()->utc()->startOfDay()->timestamp;
                            $value['uptime_seconds'] = max(0, $elapsed - (int) $down);
                        }
                    }
                    return ['value'=>$value];
                } catch (Throwable) {
                    return ['value'=>null];
                }
            });
            return $result['value'];
        } catch (Throwable) {
            return null;
        }
    }

    /** Seconds of downtime since $start (inclusive of ongoing incidents), or null when the incident list cannot be read. */
    private function downtimeToday($client, string $monitorId, \Carbon\CarbonInterface $start): ?int
    {
        try {
            $now = now()->timestamp;
            $total = 0;
            $page = 1;
            do {
                $response = $client->get('https://incidents.betterstack.com/api/v8/incidents', [
                    'monitor_id'=>$monitorId, 'from'=>$start->utc()->toDateString(), 'to'=>now()->utc()->toDateString(),
                    'per_page'=>50, 'page'=>$page,
                ]);
                if (!$response->successful() || !is_array($response->json('data'))) return null;
                foreach ($response->json('data') as $incident) {
                    $began = $incident['attributes']['started_at'] ?? null;
                    if (!$began) continue;
                    $from = max($start->timestamp, CarbonImmutable::parse($began)->timestamp);
                    $resolved = $incident['attributes']['resolved_at'] ?? null;
                    $to = min($now, $resolved ? CarbonImmutable::parse($resolved)->timestamp : $now);
                    if ($to > $from) $total += $to - $from;
                }
                $more = !empty($response->json('pagination.next'));
                $page++;
            } while ($more && $page <= 5);
            return $total;
        } catch (Throwable) {
            return null;
        }
    }
}

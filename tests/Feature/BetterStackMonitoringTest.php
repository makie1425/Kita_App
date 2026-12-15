<?php
namespace Tests\Feature;

use App\Services\BetterStackMonitoring;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class BetterStackMonitoringTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        config(['monitoring.better_stack_token'=>'test-token', 'monitoring.better_stack_monitor_id'=>'5173244', 'cache.stores.file'=>['driver'=>'array']]);
        Http::preventStrayRequests();
    }

    private function fake(string $status = 'up', int $age = 10, int $slaStatus = 200): void
    {
        Http::fake([
            '*/5173244'=>Http::response(['data'=>['id'=>'5173244','attributes'=>['status'=>$status,'last_checked_at'=>now()->subSeconds($age)->toIso8601String(),'check_frequency'=>180,'auth_password'=>'must-not-leak']]]),
            '*/5173244/sla*'=>Http::response(['data'=>['id'=>'5173244','attributes'=>['availability'=>99.5,'total_downtime'=>120]]], $slaStatus),
        ]);
    }

    public function test_reads_provider_data_caches_and_does_not_expose_credentials(): void
    {
        $this->fake();
        $service = app(BetterStackMonitoring::class);
        $data = $service->snapshot();
        $this->assertSame('Operational', $data['status']);
        $this->assertSame(99.5, $data['uptime_percentage']);
        $this->assertSame(120, $data['downtime_seconds']);
        $this->assertSame('Better Stack: today since 8:00 AM Manila (00:00 UTC)', $data['window']);
        $this->assertGreaterThanOrEqual(0, $data['uptime_seconds']);
        Http::assertSent(fn($r)=>str_contains($r->url(), '/sla') && str_contains($r->url(), 'from='.now()->utc()->toDateString()) && str_contains($r->url(), 'to='.now()->utc()->toDateString()));
        $this->assertStringNotContainsString('must-not-leak', json_encode($data));
        $this->assertStringNotContainsString('test-token', json_encode($data));
        $this->assertSame($data, $service->snapshot());
        Http::assertSentCount(2);
        Http::assertSent(fn($r)=>$r->hasHeader('Authorization','Bearer test-token'));
    }

    public function test_requests_the_utc_day_so_early_morning_in_manila_is_not_rejected(): void
    {
        // 3:00 AM on Dec 16 in Manila is still Dec 15 in UTC; Better Stack rejects a start date after today (UTC).
        $this->travelTo(\Carbon\CarbonImmutable::parse('2026-12-16 03:00:00', 'Asia/Manila'));
        $this->fake('up', 10);
        app(BetterStackMonitoring::class)->snapshot();
        Http::assertSent(fn($r)=>str_contains($r->url(), '/sla') && str_contains($r->url(), 'from=2026-12-15') && str_contains($r->url(), 'to=2026-12-15'));
    }

    public function test_today_is_counted_from_midnight_in_manila_using_incidents(): void
    {
        // 3:10 AM Manila: only 3h10m (11400s) have passed today.
        $this->travelTo(\Carbon\CarbonImmutable::parse('2026-12-16 03:10:00', 'Asia/Manila'));
        Http::fake([
            '*/api/v8/incidents*'=>Http::response(['data'=>[
                // Started yesterday evening and ended at 12:30 AM today: only 30 minutes count.
                ['attributes'=>['started_at'=>'2026-12-15T15:00:00Z', 'resolved_at'=>'2026-12-15T16:30:00Z']],
                // Ongoing since 3:00 AM: 10 minutes count.
                ['attributes'=>['started_at'=>'2026-12-15T19:00:00Z', 'resolved_at'=>null]],
                // Fully before today: ignored.
                ['attributes'=>['started_at'=>'2026-12-14T01:00:00Z', 'resolved_at'=>'2026-12-14T02:00:00Z']],
            ], 'pagination'=>['next'=>null]]),
            '*/5173244'=>Http::response(['data'=>['id'=>'5173244','attributes'=>['status'=>'up','last_checked_at'=>now()->subSeconds(10)->toIso8601String(),'check_frequency'=>180]]]),
        ]);
        $data = app(BetterStackMonitoring::class)->snapshot();
        $this->assertSame(2400, $data['downtime_seconds']);
        $this->assertSame(11400 - 2400, $data['uptime_seconds']);
        $this->assertSame(round(9000 / 11400 * 100, 4), $data['uptime_percentage']);
    }

    public function test_stale_checks_are_not_reported_as_up(): void
    {
        $this->fake('up', 1000);
        $this->assertSame('Unavailable', app(BetterStackMonitoring::class)->snapshot()['status']);
    }

    public function test_sla_failure_preserves_current_down_status_without_inventing_totals(): void
    {
        $this->fake('down', 10, 403);
        $data = app(BetterStackMonitoring::class)->snapshot();
        $this->assertSame('Down', $data['status']);
        $this->assertNull($data['uptime_percentage']);
        $this->assertNull($data['downtime_seconds']);
    }

    public function test_authentication_failure_is_unavailable_and_cached(): void
    {
        Http::fake(['*'=>Http::response([],401)]);
        $this->assertNull(app(BetterStackMonitoring::class)->snapshot());
        $this->assertNull(app(BetterStackMonitoring::class)->snapshot());
        Http::assertSentCount(1);
    }

    public function test_incomplete_configuration_does_not_send_credentials(): void
    {
        config(['monitoring.better_stack_monitor_id'=>'']);
        $this->assertNull(app(BetterStackMonitoring::class)->snapshot());
        Http::assertNothingSent();
    }
}

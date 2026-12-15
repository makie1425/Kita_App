<!doctype html><html lang="en"><head><meta charset="utf-8"><title>KITA - General Report</title>
<style>
@page { size:A4 landscape; margin:12mm; }
body{font:10px DejaVu Sans,Arial,sans-serif;color:#17233b}
.brand{border-bottom:3px solid #143c60;padding-bottom:8px;margin-bottom:10px}.brand b{font-size:22px;letter-spacing:4px;color:#143c60}.brand span{float:right;text-align:right;font-size:9px;line-height:1.6;color:#526579}
h1{font-size:18px;margin:6px 0 2px;color:#143c60}h2{font-size:14px;margin:0 0 4px;color:#143c60;page-break-after:avoid}
.filters{color:#526579;margin:4px 0 10px}
table{width:100%;border-collapse:collapse;font-size:7.5px;margin:8px 0 14px}th,td{padding:4px 5px;border-bottom:1px solid #dce4eb;text-align:left;vertical-align:top;word-wrap:break-word}th{background:#edf1f7;color:#143c60}thead{display:table-header-group}tr{page-break-inside:avoid}.numeric{text-align:right}
.contents{width:auto;min-width:50%;font-size:9px}.contents td:last-child{text-align:right;font-weight:bold}
.section{page-break-before:always}.metrics{margin:6px 0}.metrics span{display:inline-block;margin-right:18px;color:#526579}.metrics strong{color:#17233b}
.notes{color:#526579;line-height:1.5;font-size:8px}.actions{margin:16px 0}@media print{.actions{display:none}}
</style>@if(request('format') !== 'pdf') @include('reports.print-style') @endif
</head><body>
@if(request('format') !== 'pdf')@include('reports.print-back')@endif
<div class="brand"><b>KITA</b><span>Generated: {{ $generated }}<br>Prepared by: {{ $preparedBy }}</span></div>
<h1>General Report</h1>
<div class="filters">@foreach($labels as $label=>$value)@if($label!=='Type')<strong>{{ $label }}:</strong> {{ $value }} &nbsp; @endif @endforeach</div>
<strong>Contents</strong>
<table class="contents"><thead><tr><th>Table</th><th class="numeric">Records</th></tr></thead><tbody>
@foreach($sections as $section)<tr><td>{{ $section['title'] }}</td><td class="numeric">{{ number_format(count($section['rows'])) }}</td></tr>@endforeach
</tbody></table>
<p class="notes">{{ $note }}</p>
@foreach($sections as $section)
<section class="section">
<h2>{{ $section['title'] }} ({{ number_format(count($section['rows'])) }} records)</h2>
@if($section['type']==='inventory')<p class="notes">Current stock as of {{ $generated }}</p>@endif
<div class="metrics">@foreach($section['summary'] as $label=>$value)@if($label!=='Records')<span>{{ $label }}: <strong>{{ $value }}</strong></span>@endif @endforeach</div>
<table><thead><tr>@foreach($section['columns'] as $label=>$key)<th class="{{ in_array($key,$section['numericKeys'])?'numeric':'' }}">{{ $label }}</th>@endforeach</tr></thead><tbody>
@forelse($section['rows'] as $row)<tr>@foreach($section['columns'] as $key)<td class="{{ in_array($key,$section['numericKeys'])?'numeric':'' }}">{{ ($row->$key ?? null)===null ? '-' : (in_array($key,$section['moneyKeys'])?number_format((float)$row->$key,2):$row->$key) }}</td>@endforeach</tr>
@empty<tr><td colspan="{{ count($section['columns']) }}">No records for the selected filters.</td></tr>@endforelse
</tbody></table><p class="notes">{{ $section['note'] }}</p></section>
@endforeach
@if(request('format') !== 'pdf')
@include('reports.print-button', ['label' => 'Print General Report'])
@endif
</body></html>

@php
    $brand = '#1747e8'; $dark = '#1236b8'; $soft = '#667085'; $text = '#172033'; $border = '#e4e7ec';
    $font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
@endphp
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>{{ $subject }}</title>
</head>
<body style="margin:0;padding:0;background:#f7f9fc;font-family:{!! $font !!};color:{{ $text }};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">{{ $intro ?? $heading }}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f9fc;">
<tr><td align="center" style="padding:28px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">

  {{-- Banner --}}
  <tr><td align="center" style="background:{{ $dark }};background-image:linear-gradient(135deg,{{ $dark }} 0%,{{ $brand }} 60%,#3b6cf5 100%);border-radius:20px 20px 0 0;padding:34px 28px 38px;">
    <img src="{{ asset('images/kita-logo.jpg') }}" width="64" height="64" alt="KITA" style="display:block;margin:0 auto 16px;border-radius:16px;border:2px solid rgba(255,255,255,.35);background:#fff;">
    <div style="font-size:12px;font-weight:700;letter-spacing:2.4px;text-transform:uppercase;color:#cddbff;">{{ $eyebrow ?? 'KITA Retail Management' }}</div>
    <div style="font-size:30px;line-height:1.15;font-weight:800;color:#ffffff;margin:12px 0 10px;letter-spacing:-.5px;">{{ $title }}@if(!empty($accent)) <span style="color:#a9c1ff;">{{ $accent }}</span>@endif</div>
    <div style="font-size:15px;line-height:1.5;color:#dbe6ff;">{{ $subtitle ?? 'Money. Managed. Smarter.' }}</div>
  </td></tr>

  {{-- Body --}}
  <tr><td style="background:#ffffff;border:1px solid {{ $border }};border-top:0;border-radius:0 0 20px 20px;padding:30px 28px 26px;">
    <div style="font-size:12px;font-weight:800;letter-spacing:2px;text-transform:uppercase;color:{{ $brand }};">{{ $label }}</div>
    <div style="font-size:26px;line-height:1.25;font-weight:800;color:{{ $text }};margin:8px 0 12px;">{{ $heading }}</div>
    @if(!empty($intro))<p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:{{ $soft }};">{{ $intro }}</p>@endif

    @if(!empty($code))
    <table role="presentation" align="center" cellpadding="0" cellspacing="4" style="margin:6px auto 14px;"><tr>
      @foreach(str_split((string) $code) as $digit)
      <td align="center" style="width:42px;height:54px;background:#eaf0ff;border:1px solid #c9d8ff;border-radius:12px;font-size:26px;font-weight:800;color:{{ $dark }};font-family:'SFMono-Regular',Consolas,'Liberation Mono',monospace;">{{ $digit }}</td>
      @endforeach
    </tr></table>
    @endif

    @if(!empty($expires))
    <div style="text-align:center;margin:0 0 20px;"><span style="display:inline-block;background:#fdf3dc;color:#92620a;border-radius:999px;padding:6px 14px;font-size:12px;font-weight:700;">Expires in {{ $expires }}</span></div>
    @endif

    @if(!empty($credentials))
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid {{ $border }};border-radius:14px;margin:0 0 20px;background:#f7f9fc;">
      @foreach($credentials as $name => $value)
      <tr><td style="padding:13px 16px;@if(!$loop->last)border-bottom:1px solid {{ $border }};@endif">
        <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:{{ $soft }};">{{ $name }}</div>
        <div style="font-size:{{ $name === 'Temporary password' ? '18px' : '15px' }};font-weight:700;color:{{ $text }};margin-top:4px;word-break:break-all;@if($name === 'Temporary password')font-family:'SFMono-Regular',Consolas,'Liberation Mono',monospace;letter-spacing:.5px;@endif">{{ $value }}</div>
      </td></tr>
      @endforeach
    </table>
    @endif

    @if(!empty($button))
    <div style="text-align:center;margin:0 0 20px;"><a href="{{ $button['url'] }}" style="display:inline-block;background:{{ $brand }};color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;border-radius:12px;padding:13px 28px;">{{ $button['label'] }}</a></div>
    @endif

    @if(!empty($note))
    <div style="background:#eaf0ff;border-radius:12px;padding:13px 16px;font-size:13px;line-height:1.55;color:#1d3a9a;">{{ $note }}</div>
    @endif
  </td></tr>

  {{-- Footer --}}
  <tr><td align="center" style="padding:20px 16px 0;font-size:12px;line-height:1.6;color:#98a2b3;">
    {{ $footnote ?? 'If you did not expect this email, you can safely ignore it. Never share your codes or passwords with anyone.' }}<br>
    &copy; {{ date('Y') }} KITA &middot; Money. Managed. Smarter.
  </td></tr>
</table>
</td></tr>
</table>
</body>
</html>

{{ $title }}{{ !empty($accent) ? ' '.$accent : '' }}

{{ $heading }}
@if(!empty($intro)){{ $intro }}
@endif
@if(!empty($code))
Code: {{ $code }}
@endif
@if(!empty($expires))
Expires in {{ $expires }}.
@endif
@foreach(($credentials ?? []) as $name => $value)
{{ $name }}: {{ $value }}
@endforeach
@if(!empty($button))
{{ $button['label'] }}: {{ $button['url'] }}
@endif
@if(!empty($note))

{{ $note }}
@endif

{{ $footnote ?? 'If you did not expect this email, you can safely ignore it. Never share your codes or passwords with anyone.' }}

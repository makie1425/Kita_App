<?php

namespace App\Support;

use Illuminate\Support\Facades\Mail;

/**
 * Sends KITA's branded HTML emails (OTP codes, temporary passwords, security notices) with a plain-text fallback.
 *
 * Keys: eyebrow, title, accent, subtitle, label, heading, intro, code, credentials[label=>value], expires,
 * button[label,url], note, footnote.
 */
class BrandedMail
{
    public static function send(string $to, string $subject, array $data): void
    {
        $data += ['subject' => $subject];
        Mail::send(['html' => 'emails.branded', 'text' => 'emails.branded-text'], $data, function ($message) use ($to, $subject): void {
            $message->to($to)->subject($subject);
        });
    }
}

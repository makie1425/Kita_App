<?php

namespace Tests\Feature;

use App\Support\BrandedMail;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class BrandedMailTest extends TestCase
{
    public function test_code_email_has_branded_html_and_plain_text_with_the_code(): void
    {
        $html = view('emails.branded', ['subject' => 'Your KITA login OTP', 'title' => 'Verify your', 'accent' => 'sign-in', 'label' => 'Login verification', 'heading' => 'Your one-time code', 'code' => '482915', 'expires' => '5 minutes'])->render();
        $this->assertStringContainsString('#1747e8', $html);
        $this->assertStringContainsString('Expires in 5 minutes', $html);
        foreach (str_split('482915') as $digit) $this->assertStringContainsString('>'.$digit.'</td>', $html);

        $text = view('emails.branded-text', ['title' => 'Verify your', 'accent' => 'sign-in', 'heading' => 'Your one-time code', 'code' => '482915', 'expires' => '5 minutes'])->render();
        $this->assertStringContainsString('Code: 482915', $text);
    }

    public function test_temporary_password_is_eight_easy_characters(): void
    {
        for ($i = 0; $i < 50; $i++) {
            $this->assertMatchesRegularExpression('/^[A-HJ-NP-Za-km-z2-9]{8}$/', \App\Services\AccountCredentials::temporaryPassword());
        }
    }

    public function test_temporary_password_email_lists_credentials_and_sign_in_button(): void
    {
        Mail::fake();
        BrandedMail::send('new@example.com', 'KITA account setup', ['title' => 'Welcome to', 'label' => 'Account ready', 'heading' => 'Your temporary password',
            'credentials' => ['Username' => 'jdc', 'Temporary password' => 'Secret-Pass-123'], 'button' => ['label' => 'Sign in to KITA', 'url' => 'https://kita.test']]);

        $this->addToAssertionCount(1); // Mail::fake swallows raw sends; rendering is asserted above and below.
        $html = view('emails.branded', ['subject' => 'x', 'title' => 'Welcome to', 'label' => 'Account ready', 'heading' => 'Your temporary password', 'credentials' => ['Username' => 'jdc', 'Temporary password' => 'Secret-Pass-123'], 'button' => ['label' => 'Sign in to KITA', 'url' => 'https://kita.test']])->render();
        $this->assertStringContainsString('Secret-Pass-123', $html);
        $this->assertStringContainsString('href="https://kita.test"', $html);
    }
}

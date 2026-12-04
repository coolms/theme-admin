<?php

declare(strict_types=1);

namespace CoolMS\ThemeAdmin\Tests;

use CoolMS\ThemeAdmin\Controller\AdminController;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpFoundation\Response;

/**
 * The mail frame pages (the components contract's mail "mail frame page"): the document a message is drawn
 * in, served from the admin's own origin with exactly the contract's policy text, in both variants, and the headers
 * beside it. The policy is written out here, not read from the class: a test that read the constant would follow any
 * change to it.
 */
final class MailFramePageTest extends TestCase
{
    private const string POLICY = "default-src 'none'; script-src 'none'; object-src 'none'; "
        . "frame-src 'none'; form-action 'none'; base-uri 'none'; style-src 'unsafe-inline'; "
        . "img-src 'self' data:; font-src 'none'; frame-ancestors 'self'";

    private const string POLICY_WITH_IMAGES = "default-src 'none'; script-src 'none'; object-src 'none'; "
        . "frame-src 'none'; form-action 'none'; base-uri 'none'; style-src 'unsafe-inline'; "
        . "img-src 'self' data: https:; font-src 'none'; frame-ancestors 'self'";

    /** The pages as the build ships them: copied from the source the build copies. */
    private const string SOURCE = __DIR__ . '/../angular/public';

    private string $dir;

    /** @return iterable<string, array{string, string}> */
    public static function pages(): iterable
    {
        yield 'mail-frame.html' => ['mail-frame.html', self::POLICY];
        yield 'mail-frame-images.html' => ['mail-frame-images.html', self::POLICY_WITH_IMAGES];
        yield 'mail-frame-word.html' => ['mail-frame-word.html', self::POLICY];
        yield 'mail-frame-word-images.html' => ['mail-frame-word-images.html', self::POLICY_WITH_IMAGES];
    }

    /** @return iterable<string, array{string}> */
    public static function pageNames(): iterable
    {
        yield 'mail-frame.html' => ['mail-frame.html'];
        yield 'mail-frame-images.html' => ['mail-frame-images.html'];
        yield 'mail-frame-word.html' => ['mail-frame-word.html'];
        yield 'mail-frame-word-images.html' => ['mail-frame-word-images.html'];
    }

    /** @return iterable<string, array{string, string}> */
    public static function otherSpellings(): iterable
    {
        $pages = ['mail-frame.html' => self::POLICY, 'mail-frame-images.html' => self::POLICY_WITH_IMAGES,
            'mail-frame-word.html' => self::POLICY, 'mail-frame-word-images.html' => self::POLICY_WITH_IMAGES];
        foreach ($pages as $page => $policy) {
            foreach (['%s', '//%s', './%s', 'assets/../%s'] as $spelling) {
                $path = sprintf($spelling, $page);
                yield $path => [$path, $policy];
            }
        }
    }

    #[Test]
    #[DataProvider('pages')]
    public function answersWithExactlyTheContractPolicyAndItsHeaders(string $page, string $policy): void
    {
        $response = (new AdminController($this->dir))($page);

        self::assertSame(Response::HTTP_OK, $response->getStatusCode());
        self::assertSame($policy, $response->headers->get('Content-Security-Policy'));
        self::assertCount(1, $response->headers->all('content-security-policy'), 'one policy, not two');
        self::assertSame('no-referrer', $response->headers->get('Referrer-Policy'));
        self::assertSame('SAMEORIGIN', $response->headers->get('X-Frame-Options'));
        self::assertSame('nosniff', $response->headers->get('X-Content-Type-Options'));
        self::assertStringStartsWith('text/html', (string) $response->headers->get('Content-Type'));
    }

    /** The page is a document to write into: a doctype, a charset, links opening apart, no base address, no more. */
    #[Test]
    #[DataProvider('pageNames')]
    public function isAMinimalDocumentWithABaseTargetAndNoBaseAddress(string $page): void
    {
        $body = (string) (new AdminController($this->dir))($page)->getContent();

        // A Word page has no doctype at all (quirks mode, Outlook's lines); every other page is standards mode.
        if (str_contains($page, '-word')) {
            self::assertStringStartsWith('<html>', $body);
            self::assertStringNotContainsStringIgnoringCase('<!doctype', $body);
        } else {
            self::assertStringStartsWith('<!doctype html>', strtolower($body));
        }
        self::assertStringContainsString('<meta charset="utf-8">', $body);
        self::assertStringContainsString('<base target="_blank">', $body);
        self::assertDoesNotMatchRegularExpression('/<base[^>]*\bhref=/i', $body);
        self::assertMatchesRegularExpression('#<body>\s*</body>#', $body);
        self::assertStringNotContainsStringIgnoringCase('<script', $body);
    }

    /** A Word page is exactly its standard page without the doctype, so the two can never drift apart. */
    #[Test]
    public function aWordPageIsItsStandardPageWithoutTheDoctype(): void
    {
        foreach (['mail-frame' => 'mail-frame-word', 'mail-frame-images' => 'mail-frame-word-images'] as $standard => $word) {
            $page = (string) file_get_contents(self::SOURCE . '/' . $standard . '.html');
            self::assertSame(preg_replace('/^<!doctype html>\r?\n/i', '', $page), file_get_contents(self::SOURCE . '/' . $word . '.html'), $word);
        }
    }

    /** Another spelling of a frame page's path is the same page, with the same policy: chosen by the file served. */
    #[Test]
    #[DataProvider('otherSpellings')]
    public function anotherSpellingOfThePathCarriesTheSamePolicy(string $path, string $policy): void
    {
        $response = (new AdminController($this->dir))($path);

        self::assertSame(Response::HTTP_OK, $response->getStatusCode());
        self::assertSame($policy, $response->headers->get('Content-Security-Policy'));
        self::assertSame('no-referrer', $response->headers->get('Referrer-Policy'));
        self::assertSame('SAMEORIGIN', $response->headers->get('X-Frame-Options'));
        self::assertSame('nosniff', $response->headers->get('X-Content-Type-Options'));
    }

    /**
     * There is no 304 to lose the headers: the admin answers a frame page with neither an ETag nor a Last-Modified,
     * so a browser has nothing to make its request conditional on, and every answer is the full page with its policy.
     */
    #[Test]
    #[DataProvider('pages')]
    public function answersNoValidatorSoNoNotModified(string $page, string $policy): void
    {
        $response = (new AdminController($this->dir))($page);

        self::assertNull($response->headers->get('ETag'));
        self::assertNull($response->headers->get('Last-Modified'));
        self::assertSame(Response::HTTP_OK, $response->getStatusCode());
        self::assertSame($policy, $response->headers->get('Content-Security-Policy'));
    }

    /** A spelling that names no file is not the page at all: never served without its policy. */
    #[Test]
    public function aTrailingSlashIsNotServedWithoutThePolicy(): void
    {
        $response = (new AdminController($this->dir))('mail-frame.html/');

        if (Response::HTTP_OK === $response->getStatusCode()) {
            self::assertNotNull($response->headers->get('Content-Security-Policy'));
        } else {
            self::assertStringNotContainsString('<base target', (string) $response->getContent());
        }
    }

    /** Any other file of the build keeps its own headers: the policy is the frame pages' alone. */
    #[Test]
    public function anyOtherFileCarriesNoneOfThem(): void
    {
        $response = (new AdminController($this->dir))('chunk-Real.js');

        self::assertNull($response->headers->get('Content-Security-Policy'));
        self::assertNull($response->headers->get('Referrer-Policy'));
        self::assertNull($response->headers->get('X-Frame-Options'));
    }

    /**
     * A message's own CSS may name a remote url() (a background, a list marker, a cursor); the browser fetches those
     * under img-src. Until the person loads images, img-src names no remote scheme, so no url() loads, exactly as no
     * <img> does; fonts never load and @import has no host to load from. Loading images adds https: and nothing else.
     */
    #[Test]
    public function aRemoteCssUrlLoadsOnlyAfterLoadImagesAndThenOnlyOverHttps(): void
    {
        $blocked = self::directives((string) (new AdminController($this->dir))('mail-frame.html')->headers->get('Content-Security-Policy'));
        $images = self::directives((string) (new AdminController($this->dir))('mail-frame-images.html')->headers->get('Content-Security-Policy'));

        self::assertSame(["'self'", 'data:'], $blocked['img-src'], 'no remote image or CSS url() before Load images');
        self::assertSame(["'self'", 'data:', 'https:'], $images['img-src'], 'then https: only, never http: or *');
        foreach ([$blocked, $images] as $policy) {
            self::assertSame(["'none'"], $policy['font-src'], 'a message font never loads');
            self::assertSame(["'unsafe-inline'"], $policy['style-src'], 'an @import has no host to load from');
            self::assertSame(["'none'"], $policy['default-src']);
            self::assertSame(["'none'"], $policy['script-src']);
        }
    }

    /** @return array<string, list<string>> a policy's directives by name, each with its sources in order */
    private static function directives(string $policy): array
    {
        $out = [];
        foreach (array_filter(array_map('trim', explode(';', $policy))) as $directive) {
            $parts = preg_split('/\s+/', $directive) ?: [];
            $out[strtolower((string) array_shift($parts))] = $parts;
        }

        return $out;
    }

    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir() . '/admin-frame-fixture-' . bin2hex(random_bytes(6));
        mkdir($this->dir, 0o777, true);
        foreach (['mail-frame.html', 'mail-frame-images.html', 'mail-frame-word.html', 'mail-frame-word-images.html'] as $page) {
            copy(self::SOURCE . '/' . $page, $this->dir . '/' . $page);
        }
        file_put_contents($this->dir . '/chunk-Real.js', 'export const a = 1;');
        mkdir($this->dir . '/assets');
    }

    protected function tearDown(): void
    {
        foreach (['/mail-frame.html', '/mail-frame-images.html', '/mail-frame-word.html', '/mail-frame-word-images.html', '/chunk-Real.js'] as $f) {
            if (is_file($this->dir . $f)) {
                unlink($this->dir . $f);
            }
        }
        if (is_dir($this->dir . '/assets')) {
            rmdir($this->dir . '/assets');
        }
        if (is_dir($this->dir)) {
            rmdir($this->dir);
        }
    }
}

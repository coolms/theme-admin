<?php

declare(strict_types=1);

namespace CoolMS\ThemeAdmin\Controller;

use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;

use const DIRECTORY_SEPARATOR;

/**
 * Serves the Angular SPA shell and its static assets for all /admin/** paths.
 *
 * The @angular-devkit/build-angular:application builder always emits browser
 * files into a browser/ subdirectory inside the configured outputPath base, so
 * built assets live at packages/theme-admin/public/browser/.
 *
 * All /admin/** requests are caught by this controller. A request that resolves
 * to a real file inside the build output is served with its content type; every
 * other path returns index.html so Angular Router handles it client-side.
 *
 * This used to gate on an extension ALLOWLIST -- js, mjs, css, map, json,
 * ico, png, svg, webp, woff, woff2, ttf, eot, txt -- and the list went stale
 * the moment the build started shipping anything else. MEASURED when that was
 * found: the build ships 13 extensions and the list named 8, so 411 of 648
 * files were unreachable -- 225 .ftl (the pdf.js locale, which is why the PDF
 * zoom dropdown rendered raw l10n ids and blank options), 168 .bcmap (CJK
 * character maps), 14 .pfb (the pdf.js standard fonts) and 4 .wasm (the
 * openjpeg and qcms decoders). Every one of them answered with the SPA shell
 * instead: 200, text/html, 60KB of index.html where a font or a translation
 * was expected.
 *
 * Existence is the test now, so there is no list left to go stale. That makes
 * the containment check load-bearing rather than incidental: realpath()
 * collapses any .. BEFORE the prefix comparison, so a traversal cannot leave
 * the build directory.
 *
 * No Twig dependency -- file_get_contents() is used throughout.
 */
#[Route('/admin', name: 'coolms_admin', methods: ['GET', 'HEAD'])]
#[Route('/admin/{path}', name: 'coolms_admin_spa', requirements: ['path' => '.+'], methods: ['GET', 'HEAD'])]
final class AdminController
{
    /**
     * Content type per extension, lower-cased.
     *
     * Public because a test asserts it covers every extension the build
     * actually emits -- the mime map is the one keep-list left in this class,
     * and a keep-list that nothing measures is the bug above all over again.
     *
     * wasm MUST be application/wasm. WebAssembly.instantiateStreaming
     * REFUSES any other type, so an octet-stream fallback there is a silent
     * decoder failure rather than a slightly wrong header.
     *
     * @var array<string, string>
     */
    public const array MIME_TYPES = [
        'js' => 'application/javascript; charset=UTF-8',
        'mjs' => 'application/javascript; charset=UTF-8',
        'css' => 'text/css; charset=UTF-8',
        'html' => 'text/html; charset=UTF-8',
        'map' => 'application/json',
        'json' => 'application/json',
        'wasm' => 'application/wasm',
        // pdf.js locale bundles -- Fluent source, fetched as text.
        'ftl' => 'text/plain; charset=UTF-8',
        // pdf.js CJK character maps and Type1 standard fonts: both opaque.
        'bcmap' => 'application/octet-stream',
        'pfb' => 'application/octet-stream',
        'svg' => 'image/svg+xml',
        'ico' => 'image/x-icon',
        'png' => 'image/png',
        'gif' => 'image/gif',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'webp' => 'image/webp',
        'avif' => 'image/avif',
        'woff' => 'font/woff',
        'woff2' => 'font/woff2',
        'ttf' => 'font/ttf',
        'otf' => 'font/otf',
        'eot' => 'application/vnd.ms-fontobject',
        'txt' => 'text/plain; charset=UTF-8',
        'xml' => 'application/xml',
    ];

    /**
     * The mail frame page's Content-Security-Policy: one text for every host, written in the components contract
     * (pane-toolbar, mail "mail frame page"). No script, no plugin, no frame, no form, no base address;
     * inline styles on this page only; images from this origin and data: URIs.
     */
    public const string MAIL_FRAME_POLICY = "default-src 'none'; script-src 'none'; object-src 'none'; "
        . "frame-src 'none'; form-action 'none'; base-uri 'none'; style-src 'unsafe-inline'; "
        . "img-src 'self' data:; font-src 'none'; frame-ancestors 'self'";

    /** The same, once the person chose Load images for the message: remote https images too. */
    public const string MAIL_FRAME_IMAGES_POLICY = "default-src 'none'; script-src 'none'; object-src 'none'; "
        . "frame-src 'none'; form-action 'none'; base-uri 'none'; style-src 'unsafe-inline'; "
        . "img-src 'self' data: https:; font-src 'none'; frame-ancestors 'self'";

    /**
     * The two mail frame pages, by their path under /admin, and the policy each answers with. They are static files of
     * the build (angular/public); only their headers are this class's.
     *
     * @var array<string, string>
     */
    public const array MAIL_FRAME_PAGES = [
        'mail-frame.html' => self::MAIL_FRAME_POLICY,
        'mail-frame-images.html' => self::MAIL_FRAME_IMAGES_POLICY,
    ];

    /** Everything under this prefix comes from coolms/document-engine. */
    private const string FONTS_PREFIX = 'assets/document-fonts/';

    private readonly string $buildDir;
    private readonly string $fontsDir;

    /**
     * @param string|null $buildDir Overrides the build output location.
     *                              Null keeps the real one, so nothing about
     *                              production changes; a test passes a fixture
     *                              instead of requiring `ng build` to have run.
     */
    public function __construct(?string $buildDir = null, ?string $fontsDir = null)
    {
        // packages/theme-admin/public/browser/  -- Angular build output.
        // __DIR__ = .../src/Controller  ->  dirname(2) = package root.
        $this->buildDir = $buildDir ?? dirname(__DIR__, 2) . '/public/browser';

        // !! The vendored document fonts are NOT in the build. They are 7.68 MB
        // that never change, and putting them in the admin artefact would mean
        // rewriting them on every release beside 121 rehashed bundles. They ship
        // once, in coolms/document-engine, and are served from there.
        //
        // dirname(__DIR__, 3) is the directory holding this package, which is
        // `vendor/coolms` in an installation and `packages` in the development
        // tree -- the same expression finds the sibling in both layouts.
        $this->fontsDir = $fontsDir ?? dirname(__DIR__, 3) . '/document-engine/assets/fonts';
    }

    public function __invoke(string $path = '', ?Request $request = null): Response
    {
        $filePath = '' === $path ? null : $this->resolve($path);

        if (null !== $filePath) {
            // is_file() passing does not mean the read succeeds -- permissions,
            // an I/O error, or a rebuild swapping the file between the two
            // calls all return false here.
            $body = file_get_contents($filePath);
            if (false === $body) {
                return new Response('', Response::HTTP_INTERNAL_SERVER_ERROR);
            }

            return new Response(
                $body,
                Response::HTTP_OK,
                ['Content-Type' => $this->mimeType($filePath)] + $this->mailFrameHeaders($filePath),
            );
        }

        // A path that LOOKS like a build asset and did not resolve is a
        // missing asset, not a client-side route. Answering it with the shell
        // returns 200 and 60KB of HTML under the content type the browser
        // asked for, so a stale index.html requesting a chunk that no longer
        // exists surfaces as `Unexpected token '=>'` in a file that was never
        // JavaScript -- a syntax error pointing at a line that does not exist.
        //
        // An Angular route never carries a file extension; every build asset
        // does. That is the whole test, and it needs no list to stay current
        // beyond the mime map this class already has to keep.
        //
        // Except a page the person opens: a file's own address (`/admin/files/docs/note.txt#view`) carries the
        // file's extension, and a reload or a link to it is a navigation, which the browser says. A script or a
        // style asked for by a stale index.html is no navigation, so it still gets the 404.
        if ('' !== $path && isset(self::MIME_TYPES[$this->extension($path)]) && !self::isNavigation($request)) {
            return new Response(
                'Not found in the admin build output.',
                Response::HTTP_NOT_FOUND,
                ['Content-Type' => 'text/plain; charset=UTF-8'],
            );
        }

        // All other requests -> Angular shell.
        $indexPath = $this->buildDir . '/index.html';

        if (!is_file($indexPath)) {
            return new Response(
                '<html><body><p>Admin SPA not built yet.</p>'
                . '<p>Run <code>cd packages/theme-admin/angular && npm run build</code></p>'
                . '</body></html>',
                Response::HTTP_SERVICE_UNAVAILABLE,
                ['Content-Type' => 'text/html'],
            );
        }

        $shell = file_get_contents($indexPath);
        if (false === $shell) {
            return new Response(
                '<html><body><p>Admin SPA shell could not be read.</p></body></html>',
                Response::HTTP_INTERNAL_SERVER_ERROR,
                ['Content-Type' => 'text/html'],
            );
        }

        return new Response(
            $shell,
            Response::HTTP_OK,
            [
                'Content-Type' => 'text/html; charset=UTF-8',
                // index.html is not content-hashed -- must not be cached so browsers
                // always get the latest script/style filenames after a rebuild.
                'Cache-Control' => 'no-store',
            ],
        );
    }

    /**
     * Whether the browser opens a page: it says so in Sec-Fetch-Mode, and a browser that does not send it asks a
     * page for HTML. A script, a style, a font or an image is fetched with neither.
     */
    private static function isNavigation(?Request $request): bool
    {
        if (null === $request) {
            return false;
        }
        $mode = $request->headers->get('Sec-Fetch-Mode');
        if (null !== $mode) {
            return 'navigate' === $mode;
        }

        return str_contains((string) $request->headers->get('Accept'), 'text/html');
    }

    /**
     * Absolute path of a real file inside the build directory, or null.
     *
     * realpath() resolves `..` and symlinks BEFORE the prefix comparison, which
     * is what makes the comparison a containment check rather than a string
     * test on attacker-supplied text.
     */
    private function resolve(string $path): ?string
    {
        // The font prefix is served from the package that owns the files. The
        // URL is unchanged, so nothing on the client had to learn a new one.
        if (str_starts_with($path, self::FONTS_PREFIX)) {
            return $this->resolveIn($this->fontsDir, substr($path, strlen(self::FONTS_PREFIX)));
        }

        return $this->resolveIn($this->buildDir, $path);
    }

    /**
     * Absolute path of a real file inside $dir, or null.
     *
     * realpath() resolves `..` and symlinks BEFORE the prefix comparison, which
     * is what makes the comparison a containment check rather than a string
     * test on attacker-supplied text. Both roots get the same treatment: a
     * second root is a second place to escape from.
     */
    private function resolveIn(string $dir, string $path): ?string
    {
        $root = realpath($dir);
        if (false === $root) {
            return null;
        }

        $candidate = realpath($root . '/' . $path);
        if (false === $candidate || !is_file($candidate)) {
            return null;
        }

        return str_starts_with($candidate, $root . DIRECTORY_SEPARATOR) ? $candidate : null;
    }

    /**
     * Lower-cased extension of a path, or '' when it has none.
     *
     * A client-side route has none, which is what separates it from an asset.
     */
    private function extension(string $path): string
    {
        return strtolower(pathinfo($path, PATHINFO_EXTENSION));
    }

    /**
     * The mail frame page's own headers: its policy, no referrer for the remote images it may load, framed by this
     * origin only, no sniffing. The application's policy listener leaves a response that carries its own policy alone.
     * Empty for any other file.
     *
     * Chosen by the file resolved, never by the path as asked: `./mail-frame.html` or `x/../mail-frame.html` is the
     * same page, and must not be served without its policy.
     *
     * @return array<string, string>
     */
    private function mailFrameHeaders(string $filePath): array
    {
        $root = realpath($this->buildDir);
        if (false === $root || !str_starts_with($filePath, $root . DIRECTORY_SEPARATOR)) {
            return [];
        }
        $policy = self::MAIL_FRAME_PAGES[substr($filePath, strlen($root) + 1)] ?? null;
        if (null === $policy) {
            return [];
        }

        return [
            'Content-Security-Policy' => $policy,
            'Referrer-Policy' => 'no-referrer',
            'X-Frame-Options' => 'SAMEORIGIN',
            'X-Content-Type-Options' => 'nosniff',
        ];
    }

    private function mimeType(string $path): string
    {
        $extension = strtolower(pathinfo($path, PATHINFO_EXTENSION));

        return self::MIME_TYPES[$extension] ?? 'application/octet-stream';
    }
}

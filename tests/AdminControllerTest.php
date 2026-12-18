<?php

declare(strict_types=1);

namespace CoolMS\ThemeAdmin\Tests;

use CoolMS\ThemeAdmin\Controller\AdminController;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use ReflectionClass;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;

/**
 * What a /admin/** request receives.
 *
 * Written against a fixture rather than the real build output, so it runs in a
 * clean checkout where `ng build` has never been executed -- which is what CI
 * gets.
 */
final class AdminControllerTest extends TestCase
{
    private string $dir;

    /**
     * The shell is static files: it answers GET and HEAD, and any other method is the router's 405. The backend's
     * public-surface list names `GET /admin` and `GET /admin/{path}`, and that is true only when the routes say so.
     */
    #[Test]
    public function theShellAnswersGetAndHeadOnly(): void
    {
        $routes = new ReflectionClass(AdminController::class)->getAttributes(Route::class);

        self::assertCount(2, $routes);
        foreach ($routes as $route) {
            self::assertSame(['GET', 'HEAD'], $route->newInstance()->methods, (string) $route->newInstance()->name);
        }
    }

    #[Test]
    public function aMissingAssetIs404AndNotTheShell(): void
    {
        $response = (new AdminController($this->dir))('chunk-Gone.js');

        // The failure this prevents: 200 with the SPA shell under
        // `application/javascript`, which a browser reports as a syntax error
        // at a line that does not exist. A stale index.html asking for a
        // rebuilt-away chunk is the ordinary way to reach it.
        self::assertSame(Response::HTTP_NOT_FOUND, $response->getStatusCode());
        self::assertStringNotContainsString(
            '<html',
            (string) $response->getContent(),
        );
    }

    #[Test]
    public function aFileAddressOpenedAsAPageGetsTheShellAndAMissingScriptStill404(): void
    {
        $controller = new AdminController($this->dir);
        $page = Request::create('/admin/files/docs/note.txt', 'GET', [], [], [], [
            'HTTP_SEC_FETCH_MODE' => 'navigate', 'HTTP_ACCEPT' => 'text/html,application/xhtml+xml,*/*;q=0.8',
        ]);
        $opened = $controller('files/docs/note.txt', $page);
        self::assertSame(Response::HTTP_OK, $opened->getStatusCode());
        self::assertStringContainsString('shell', (string) $opened->getContent());

        // A browser without Sec-Fetch-Mode: the page asks for HTML.
        $older = Request::create('/admin/files/docs/photo.png', 'GET', [], [], [], ['HTTP_ACCEPT' => 'text/html']);
        self::assertSame(Response::HTTP_OK, $controller('files/docs/photo.png', $older)->getStatusCode());

        // The control: a script a stale page asks for is no navigation, and is still 404.
        $script = Request::create('/admin/chunk-Gone.js', 'GET', [], [], [], [
            'HTTP_SEC_FETCH_MODE' => 'no-cors', 'HTTP_ACCEPT' => '*/*',
        ]);
        self::assertSame(Response::HTTP_NOT_FOUND, $controller('chunk-Gone.js', $script)->getStatusCode());
        $noHeaders = Request::create('/admin/chunk-Gone.js');
        $noHeaders->headers->remove('Accept');
        self::assertSame(Response::HTTP_NOT_FOUND, $controller('chunk-Gone.js', $noHeaders)->getStatusCode());
    }

    #[Test]
    public function aClientSideRouteGetsTheShell(): void
    {
        // The other half: a rule that 404s anything unresolved would pass the
        // test above and break every deep link. A route carries no extension.
        $response = (new AdminController($this->dir))('navi/trees/42');

        self::assertSame(Response::HTTP_OK, $response->getStatusCode());
        self::assertStringContainsString('shell', (string) $response->getContent());
        self::assertStringContainsString(
            'text/html',
            (string) $response->headers->get('Content-Type'),
        );
    }

    #[Test]
    public function aRealAssetIsServedWithItsOwnContentType(): void
    {
        $response = (new AdminController($this->dir))('chunk-Real.js');

        self::assertSame(Response::HTTP_OK, $response->getStatusCode());
        self::assertSame('export const a = 1;', (string) $response->getContent());
        self::assertStringContainsString(
            'application/javascript',
            (string) $response->headers->get('Content-Type'),
        );
    }

    #[Test]
    public function aTraversalCannotLeaveTheBuildDirectory(): void
    {
        // The containment check is load-bearing now that existence is the only
        // other test: realpath() collapses the .. before the prefix compare.
        $response = (new AdminController($this->dir))('../../composer.json');

        self::assertNotSame(
            Response::HTTP_OK,
            $response->getStatusCode(),
            'A traversal must not be served, even though the target exists.',
        );
    }

    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir() . '/admin-fixture-' . bin2hex(random_bytes(6));
        mkdir($this->dir, 0o777, true);
        file_put_contents($this->dir . '/index.html', '<html><body>shell</body></html>');
        file_put_contents($this->dir . '/chunk-Real.js', 'export const a = 1;');
    }

    protected function tearDown(): void
    {
        // Deepest first: removing a parent before its children is a warning,
        // and this package's phpunit config turns warnings into failures.
        foreach (['/chunk-Real.js', '/index.html'] as $f) {
            if (is_file($this->dir . $f)) {
                unlink($this->dir . $f);
            }
        }
        if (is_dir($this->dir)) {
            rmdir($this->dir);
        }
    }
}

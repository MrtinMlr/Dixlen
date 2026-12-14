import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isBlockedHostname, parsePreviewUrl, extractLinkPreview, fetchLinkPreview,
} from "../src/linkpreview.ts";

test("SSRF gate blocks private/loopback/link-local hosts", () => {
  for (const host of [
    "localhost", "foo.localhost", "printer.local", "db.internal",
    "127.0.0.1", "10.0.0.5", "172.16.0.1", "172.31.255.255",
    "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1",
    "224.0.0.1", "255.255.255.255", "192.0.2.1", "198.51.100.1",
    "[::1]", "[::]", "[fe80::1]", "[fd00::1]", "[ff02::1]",
    "[::ffff:127.0.0.1]", "[::ffff:7f00:1]", "intranet",
    "2130706433", "0x7f000001", "metadata.google.internal",
  ]) {
    assert.equal(isBlockedHostname(host), true, host);
  }
  for (const host of [
    "example.com", "www.wikipedia.org", "8.8.8.8", "172.32.0.1",
    "192.169.0.1", "[2606:4700:4700::1111]", "sub.domain.co.uk",
  ]) {
    assert.equal(isBlockedHostname(host), false, host);
  }
});

test("parsePreviewUrl: scheme, credentials, ports", () => {
  assert.equal(parsePreviewUrl("https://example.com/a?b=1#frag")?.toString(),
    "https://example.com/a?b=1");
  assert.equal(parsePreviewUrl("http://example.com:80/")?.port, "");
  assert.equal(parsePreviewUrl("https://example.com:8443/"), null);
  assert.equal(parsePreviewUrl("http://example.com:8080/"), null);
  assert.equal(parsePreviewUrl("file:///etc/passwd"), null);
  assert.equal(parsePreviewUrl("javascript:alert(1)"), null);
  assert.equal(parsePreviewUrl("https://user:pass@example.com/"), null);
  assert.equal(parsePreviewUrl("https://127.0.0.1/admin"), null);
  assert.equal(parsePreviewUrl("not a url"), null);
  assert.equal(parsePreviewUrl(42), null);
});

test("extractLinkPreview reads og tags and re-gates the image", () => {
  const html = `<html><head><title>Fallback</title>
    <meta property="og:title" content="Hello &amp; welcome">
    <meta property="og:description" content="A  description">
    <meta property="og:image" content="/img.png">
    <meta property="og:site_name" content="Example"></head></html>`;
  const preview = extractLinkPreview(html, new URL("https://example.com/post"));
  assert.equal(preview.title, "Hello & welcome");
  assert.equal(preview.description, "A description");
  assert.equal(preview.image, "https://example.com/img.png");
  assert.equal(preview.site_name, "Example");
  const evil = extractLinkPreview(
    `<meta property="og:image" content="http://169.254.169.254/latest">`,
    new URL("https://example.com/"),
  );
  assert.equal(evil.image, null);
});

test("fetchLinkPreview follows gated redirects, blocks private bounce", async () => {
  const page = (body, headers = {}) => new Response(body, {
    status: 200, headers: { "Content-Type": "text/html", ...headers },
  });
  const okFetch = async (url) => {
    if (url === "https://example.com/old") {
      return new Response(null, {
        status: 302, headers: { Location: "https://example.com/new" },
      });
    }
    return page("<title>New</title>");
  };
  const preview = await fetchLinkPreview("https://example.com/old", okFetch);
  assert.equal(preview.title, "New");
  assert.equal(preview.url, "https://example.com/new");

  const evilFetch = async () => new Response(null, {
    status: 302, headers: { Location: "http://169.254.169.254/latest/meta-data" },
  });
  assert.equal(await fetchLinkPreview("https://example.com/", evilFetch), null);

  const jsonFetch = async () => new Response("{}", {
    status: 200, headers: { "Content-Type": "application/json" },
  });
  assert.equal(await fetchLinkPreview("https://example.com/", jsonFetch), null);
  assert.equal(await fetchLinkPreview("https://127.0.0.1/", okFetch), null);
});

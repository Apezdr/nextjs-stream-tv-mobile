import { withDeviceGroup } from "../deepLinkGroup";

describe("withDeviceGroup", () => {
  it("opens a link that names no group in the device's own group", () => {
    expect(
      withDeviceGroup(
        "routertv://watch/abc?type=tv&season=1&episode=7",
        "(tv)",
      ),
    ).toBe("routertv://(tv)/(protected)/watch/abc?type=tv&season=1&episode=7");
    expect(withDeviceGroup("routertv://watch/abc?type=movie", "(mobile)")).toBe(
      "routertv://(mobile)/(protected)/watch/abc?type=movie",
    );
    expect(withDeviceGroup("routertv://media-info/abc", "(tv)")).toBe(
      "routertv://(tv)/(protected)/media-info/abc",
    );
  });

  it("handles the three-slash form and a bare path", () => {
    expect(withDeviceGroup("routertv:///watch/abc?type=tv", "(tv)")).toBe(
      "routertv://(tv)/(protected)/watch/abc?type=tv",
    );
    expect(withDeviceGroup("/watch/abc?type=tv", "(tv)")).toBe(
      "/(tv)/(protected)/watch/abc?type=tv",
    );
    expect(withDeviceGroup("/watch/abc#top", "(mobile)")).toBe(
      "/(mobile)/(protected)/watch/abc#top",
    );
  });

  it("leaves a link that already names this device's group", () => {
    const link = "routertv://(tv)/(protected)/watch/abc?type=tv";
    expect(withDeviceGroup(link, "(tv)")).toBe(link);
  });

  it("moves a link that names the other device's group", () => {
    expect(
      withDeviceGroup(
        "routertv://(mobile)/(protected)/watch/abc?type=tv",
        "(tv)",
      ),
    ).toBe("routertv://(tv)/(protected)/watch/abc?type=tv");
    expect(
      withDeviceGroup("routertv://(tv)/(protected)/watch/abc", "(mobile)"),
    ).toBe("routertv://(mobile)/(protected)/watch/abc");
  });

  it("leaves the root, as the app is started from the launcher", () => {
    expect(withDeviceGroup("routertv:///", "(tv)")).toBe("routertv:///");
    expect(withDeviceGroup("routertv://", "(tv)")).toBe("routertv://");
    expect(withDeviceGroup("/", "(mobile)")).toBe("/");
    expect(withDeviceGroup("routertv://?x=1", "(tv)")).toBe("routertv://?x=1");
  });

  it("leaves the routes that sit outside both groups", () => {
    for (const link of [
      "routertv://login",
      "routertv://login/qr?code=1",
      "routertv://pending-approval",
      "routertv://_sitemap",
      "routertv://+not-found",
      "routertv://(other)/thing",
    ]) {
      expect(withDeviceGroup(link, "(tv)")).toBe(link);
    }
  });

  it("leaves a development build's launch link", () => {
    const link =
      "routertv://expo-development-client/?url=http%3A%2F%2F10.0.2.2%3A8081";
    expect(withDeviceGroup(link, "(tv)")).toBe(link);
  });

  it("leaves links of another scheme and text that is not a link", () => {
    for (const link of [
      "https://example.com/watch/abc",
      "exp+app://expo-development-client/?url=http%3A%2F%2Fhost",
      "exp://192.168.1.2:8081/--/watch/abc",
      "watch/abc",
      "",
    ]) {
      expect(withDeviceGroup(link, "(tv)")).toBe(link);
    }
  });

  it("reads the scheme whatever its case", () => {
    expect(withDeviceGroup("RouterTV://watch/abc", "(tv)")).toBe(
      "RouterTV://(tv)/(protected)/watch/abc",
    );
  });
});

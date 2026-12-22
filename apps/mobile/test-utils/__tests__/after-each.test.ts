/**
 * What `after-each.ts` leaves for the next test: no recorded mock call, and
 * every mock's implementation still in place.
 */
import { describe, expect, it, jest } from "@jest/globals";

const mock = jest.fn((value: string) => value.toUpperCase());

describe("mocks between tests", () => {
  it("records a call during a test", () => {
    mock("first");

    expect(mock.mock.calls).toStrictEqual([["first"]]);
  });

  it("starts the next test with no call recorded and the mock still working", () => {
    expect(mock.mock.calls).toStrictEqual([]);
    expect(mock("second")).toBe("SECOND");
  });
});

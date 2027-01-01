import { QueryClient } from "@tanstack/react-query";
import { expect, test } from "vitest";
import { oldReads } from "./oldReads.js";

const queryKey = ["lease", "l1"];

/** M-28: what a save puts in place itself is not the record read again. */
test("a read that failed stays old when a save fills in its data, until it is read", async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { isOld } = oldReads(queryClient.getQueryCache());
  const read = (queryFn: () => Promise<string>) =>
    queryClient.fetchQuery({ queryKey, queryFn }).catch(() => undefined);
  const old = () => {
    const query = queryClient.getQueryCache().find({ queryKey });
    return query !== undefined && isOld(query);
  };
  await read(() => Promise.resolve("first"));
  expect(old()).toBe(false);
  await read(() => Promise.reject(new TypeError("Failed to fetch")));
  expect(old()).toBe(true);
  queryClient.setQueryData(queryKey, "saved");
  expect(old()).toBe(true);
  await read(() => Promise.resolve("again"));
  expect(old()).toBe(false);
});

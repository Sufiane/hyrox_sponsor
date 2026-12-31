export async function withMinimumDuration<T>(minimumMilliseconds: number, work: () => Promise<T>): Promise<T> {
  const [result] = await Promise.all([
    work(),
    new Promise<void>((resolve) => setTimeout(resolve, minimumMilliseconds)),
  ]);

  return result;
}

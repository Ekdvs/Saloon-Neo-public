export const skipTake = (page: number, limit: number) => ({
  skip: (page - 1) * limit,
  take: limit,
});

export const pageMeta = (page: number, limit: number, totalItems: number) => {
  const totalPages = Math.max(1, Math.ceil(totalItems / limit));
  return {
    currentPage: page,
    pageSize: limit,
    totalPages,
    totalItems,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  };
};

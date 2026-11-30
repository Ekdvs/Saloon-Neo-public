export const generateNo = (prefix: string, lastNo: number = 0): string => {
  return `${prefix}-${(lastNo + 1).toString().padStart(6, "0")}`;
};

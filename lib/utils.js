import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export function countToken(inputText) {
  if (!inputText || typeof inputText !== "string") return 0;
  return inputText
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

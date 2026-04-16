import { isTermDark } from "is-term-dark";

const result = await isTermDark();

if (result === null) {
  console.log("Could not detect terminal background (not a TTY or timed out).");
} else if (result) {
  console.log("Your terminal has a dark background.");
} else {
  console.log("Your terminal has a light background.");
}

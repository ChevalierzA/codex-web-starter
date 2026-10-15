"use strict";

const countOutput = document.getElementById("count");
const incrementButton = document.getElementById("increment");
let count = 0;

incrementButton.addEventListener("click", () => {
  count += 1;
  countOutput.textContent = String(count);
});

document.addEventListener("DOMContentLoaded", () => {
  const openOptionsButton = document.querySelector("#openOptions");
  if (openOptionsButton) {
    openOptionsButton.addEventListener("click", () => {
      chrome.runtime.openOptionsPage();
    });
  }
});

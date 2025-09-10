// Background service worker for Overflow Detector
chrome.runtime.onInstalled.addListener(() => {
  console.log('Overflow Detector extension installed');
});

// Handle any background tasks if needed

import { cleanClue } from "./clues.js";

const V1_KEY = "cluelog-notebook";

const database = new Promise((resolve, reject) => {
  const request = indexedDB.open("cluelog", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("clues", { keyPath: "id" });
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

// One transaction: every change is stored, or none is.
export async function writeClues(changed, removedIds = []) {
  const transaction = (await database).transaction("clues", "readwrite");
  const store = transaction.objectStore("clues");
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    for (const clue of changed) store.put(clue);
    for (const id of removedIds) store.delete(id);
  });
}

export async function loadClues() {
  const old = localStorage.getItem(V1_KEY);
  if (old) {
    await writeClues(await Promise.all(JSON.parse(old).map(reviveClue)));
    // Only dropped once the copy above has committed.
    localStorage.removeItem(V1_KEY);
    localStorage.removeItem("cluelog-name");
  }
  const request = (await database).transaction("clues").objectStore("clues").getAll();
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function reviveClue(raw) {
  const clue = cleanClue(raw);
  clue.images = await Promise.all(clue.images.map(async image => (await fetch(image)).blob()));
  return clue;
}

const dataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

export async function backupFile(clues) {
  const parts = [];
  for (const clue of clues) parts.push(JSON.stringify({ ...clue, images: await Promise.all(clue.images.map(dataUrl)) }));
  return new Blob(['{"format":"cluelog","version":2,"clues":[', parts.join(",\n"), "]}"], { type: "application/json" });
}

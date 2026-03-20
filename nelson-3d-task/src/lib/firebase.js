import { initializeApp } from "firebase/app";
import { getFirestore, doc, updateDoc, collection, getDocs } from "firebase/firestore";
import { getAnalytics } from "firebase/analytics";


const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);

//fetch models from Firestore
export const fetchModelsFromDB = async () => {
  const querySnapshot = await getDocs(collection(db, "models"));
  return querySnapshot.docs.map(doc => ({
    id: doc.id,
    ...doc.data()
  }));
};

// Helper za update transformacija
export const updateModelInDB = async (id, position, rotation) => {
  const modelRef = doc(db, "models", id);
  try {
    await updateDoc(modelRef, { position, rotation });
  } catch (error) {
    console.error("Greška pri spašavanju u Firebase:", error);
  }
};

export const saveModelTransform = async (id, position, rotation) => {
  const modelRef = doc(db, "models", id);
  try {
    await updateDoc(modelRef, { position, rotation });
    console.log(`Model ${id} spašen!`);
  } catch (error) {
    console.error("Greška pri spašavanju:", error);
  }
};
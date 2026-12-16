
from pathlib import Path

import joblib
import pandas as pd

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field


BASE_DIR = Path(__file__).resolve().parents[1]

MODEL_PATH = (
    BASE_DIR / "app" / "models" / "crop_yield_model.joblib"
)

app = FastAPI(
    title="LyephAgric AI",
    description="Agricultural machine learning prediction service",
    version="0.1.0",
)

model = None


class CropYieldRequest(BaseModel):
    crop_type: str
    soil_type: str
    irrigation: str

    rainfall_mm: float = Field(ge=0)
    average_temperature_c: float
    area_hectares: float = Field(gt=0)
    fertilizer_kg: float = Field(ge=0)


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "LyephAgric AI ML Service",
        "model_loaded": model is not None,
    }


@app.post("/predict/crop-yield")
def predict_crop_yield(request: CropYieldRequest):
    if model is None:
        raise HTTPException(
            status_code=503,
            detail="Crop yield model has not been trained yet.",
        )

    input_data = pd.DataFrame([request.model_dump()])

    prediction = model.predict(input_data)[0]

    return {
        "crop": request.crop_type,
        "predicted_yield_tonnes": round(float(prediction), 3),
        "unit": "tonnes",
        "model": "Random Forest",
        "notice": "Prediction is an estimate, not a guaranteed harvest."
    }


@app.on_event("startup")
def load_model():
    global model

    if MODEL_PATH.exists():
        model = joblib.load(MODEL_PATH)

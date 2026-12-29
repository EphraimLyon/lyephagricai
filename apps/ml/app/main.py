from contextlib import asynccontextmanager
from math import cos, pi, sin
from pathlib import Path
from typing import Any

import joblib
import pandas as pd
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field


BASE_DIR = Path(__file__).resolve().parents[1]

MODEL_PATH = (
    BASE_DIR
    / "models"
    / "baseline"
    / "best_baseline_pipeline.joblib"
)

model: Any | None = None


class CropYieldRequest(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
    )

    # Numerical features
    farm_size_ha: float = Field(gt=0, le=100_000)
    soil_ph: float = Field(ge=0, le=14)
    organic_matter_pct: float = Field(ge=0, le=100)
    annual_rainfall_mm: float = Field(ge=0)
    mean_temperature_c: float
    fertilizer_n_kg_ha: float = Field(ge=0)
    fertilizer_p_kg_ha: float = Field(ge=0)
    fertilizer_k_kg_ha: float = Field(ge=0)
    pest_pressure_score: float = Field(ge=0, le=10)
    disease_pressure_score: float = Field(ge=0, le=10)

    # Planting month is converted into two cyclical features.
    planting_month: int = Field(ge=1, le=12)

    # Categorical features
    state: str = Field(min_length=1)
    agroecological_zone: str = Field(min_length=1)
    crop: str = Field(min_length=1)
    variety: str = Field(min_length=1)
    soil_type: str = Field(min_length=1)
    irrigation: str = Field(min_length=1)
    planting_material_type: str = Field(min_length=1)
    planting_material_unit: str = Field(min_length=1)
    weed_control: str = Field(min_length=1)


@asynccontextmanager
async def lifespan(_: FastAPI):
    global model

    if MODEL_PATH.is_file():
        model = joblib.load(MODEL_PATH)
        print(f"Crop-yield model loaded from: {MODEL_PATH}")
    else:
        model = None
        print(f"WARNING: Model artifact not found: {MODEL_PATH}")

    yield

    model = None


app = FastAPI(
    title="LyephAgricAI ML Service",
    description="Agricultural machine-learning prediction service.",
    version="0.2.0",
    lifespan=lifespan,
)


@app.get("/health")
def health_check():
    return {
        "status": "healthy" if model is not None else "degraded",
        "service": "LyephAgricAI ML Service",
        "model_loaded": model is not None,
    }


@app.post("/predict/crop-yield")
def predict_crop_yield(request: CropYieldRequest):
    if model is None:
        raise HTTPException(
            status_code=503,
            detail=(
                "Crop-yield model is unavailable. "
                "Train the baseline model first."
            ),
        )

    input_values = request.model_dump(
        exclude={"planting_month"}
    )

    month_angle = 2 * pi * request.planting_month / 12

    input_values["planting_month_sin"] = sin(month_angle)
    input_values["planting_month_cos"] = cos(month_angle)

    feature_columns = list(model.feature_names_in_)

    input_data = pd.DataFrame(
        [input_values],
        columns=feature_columns,
    )

    predicted_yield = float(model.predict(input_data)[0])

    total_yield = predicted_yield * request.farm_size_ha

    return {
        "crop": request.crop,
        "farm_size_ha": request.farm_size_ha,
        "predicted_yield_kg_per_hectare": round(
            predicted_yield, 2
        ),
        "estimated_total_yield_kg": round(
            total_yield, 2
        ),
        "estimated_total_yield_tonnes": round(
            total_yield / 1000, 3
        ),
        "unit": "kg/ha",
        "model": "Random Forest baseline",
        "dataset": "Synthetic crop-yield dataset",
        "notice": (
            "This is an experimental estimate from a "
            "synthetic-data model, not a guaranteed harvest "
            "or a validated field recommendation."
        ),
    }

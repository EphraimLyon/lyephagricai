package models

import (
	"time"

	"github.com/google/uuid"
)

type Booking struct {
	ID             uuid.UUID `json:"id"`
	VehicleID      uuid.UUID `json:"vehicle_id"`
	RenterID       uuid.UUID `json:"renter_id"`
	OwnerID        uuid.UUID `json:"owner_id"`
	StartAt        time.Time `json:"start_at"`
	EndAt          time.Time `json:"end_at"`
	TotalAmount    string    `json:"total_amount"`
	Currency       string    `json:"currency"`
	Status         string    `json:"status"`
	IdempotencyKey *string   `json:"idempotency_key,omitempty"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

type CreateBookingRequest struct {
	VehicleID   string    `json:"vehicle_id" binding:"required"`
	RenterID    string    `json:"renter_id" binding:"required"`
	OwnerID     string    `json:"owner_id" binding:"required"`
	StartAt     time.Time `json:"start_at" binding:"required"`
	EndAt       time.Time `json:"end_at" binding:"required"`
	TotalAmount string    `json:"total_amount" binding:"required"`
	Currency    string    `json:"currency"`
}

type AvailabilityResponse struct {
	Available bool `json:"available"`
}

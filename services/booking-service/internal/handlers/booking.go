package handlers

import (
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lyeph/vehicle-sharing-platform/booking-service/internal/middleware"
	"github.com/lyeph/vehicle-sharing-platform/booking-service/internal/models"
)

type BookingHandler struct {
	DB *pgxpool.Pool
}

var amountPattern = regexp.MustCompile(`^\d{1,10}(\.\d{1,2})?$`)

const bookingColumns = `
	id, vehicle_id, renter_id, owner_id,
	start_at, end_at, total_amount, currency,
	status, idempotency_key, created_at, updated_at
`

func scanBooking(row pgx.Row) (models.Booking, error) {
	var booking models.Booking

	err := row.Scan(
		&booking.ID,
		&booking.VehicleID,
		&booking.RenterID,
		&booking.OwnerID,
		&booking.StartAt,
		&booking.EndAt,
		&booking.TotalAmount,
		&booking.Currency,
		&booking.Status,
		&booking.IdempotencyKey,
		&booking.CreatedAt,
		&booking.UpdatedAt,
	)

	return booking, err
}

func (h *BookingHandler) CreateBooking(c *gin.Context) {
	var req models.CreateBookingRequest

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "Invalid booking request",
		})
		return
	}

	vehicleID, err := uuid.Parse(req.VehicleID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid vehicle_id"})
		return
	}

	// renterID, err := uuid.Parse(req.RenterID)
	// if err != nil {
	// 	c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid renter_id"})
	// 	return
	// }

	renterIDValue, exists := c.Get(middleware.UserIDContextKey)
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Authentication required"})
		return
	}

	renterID, ok := renterIDValue.(uuid.UUID)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid authenticated user"})
		return
	}

	ownerID, err := uuid.Parse(req.OwnerID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid owner_id"})
		return
	}

	if renterID == ownerID {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "A vehicle owner cannot book their own vehicle",
		})
		return
	}

	if !req.EndAt.After(req.StartAt) || !req.StartAt.After(time.Now()) {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "Booking dates must be valid and in the future",
		})
		return
	}

	req.TotalAmount = strings.TrimSpace(req.TotalAmount)

	if !amountPattern.MatchString(req.TotalAmount) {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "total_amount must be a non-negative amount with at most two decimal places",
		})
		return
	}

	currency := strings.ToUpper(strings.TrimSpace(req.Currency))
	if currency == "" {
		currency = "NGN"
	}

	if len(currency) != 3 {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "Currency must contain exactly three characters",
		})
		return
	}

	idempotencyKey := strings.TrimSpace(c.GetHeader("Idempotency-Key"))

	if len(idempotencyKey) > 100 {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "Idempotency-Key cannot exceed 100 characters",
		})
		return
	}

	var key *string
	if idempotencyKey != "" {
		key = &idempotencyKey
	}

	query := `
		INSERT INTO bookings (
			vehicle_id, renter_id, owner_id,
			start_at, end_at, total_amount,
			currency, idempotency_key
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		RETURNING ` + bookingColumns

	booking, err := scanBooking(h.DB.QueryRow(
		c.Request.Context(),
		query,
		vehicleID,
		renterID,
		ownerID,
		req.StartAt,
		req.EndAt,
		req.TotalAmount,
		currency,
		key,
	))

	if err != nil {
		var pgErr *pgconn.PgError

		if errors.As(err, &pgErr) {
			if pgErr.Code == "23P01" {
				c.JSON(http.StatusConflict, gin.H{
					"error": "This vehicle is already booked for the selected period",
				})
				return
			}

			if pgErr.Code == "23505" && key != nil {
				existing, lookupErr := scanBooking(h.DB.QueryRow(
					c.Request.Context(),
					`SELECT `+bookingColumns+`
					 FROM bookings
					 WHERE renter_id = $1 AND idempotency_key = $2`,
					renterID,
					*key,
				))

				if lookupErr == nil {
					c.JSON(http.StatusOK, existing)
					return
				}
			}
		}

		c.JSON(http.StatusInternalServerError, gin.H{
			"error": "Could not create booking",
		})
		return
	}

	c.JSON(http.StatusCreated, booking)
}

func (h *BookingHandler) GetBooking(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid booking ID"})
		return
	}

	// booking, err := scanBooking(h.DB.QueryRow(
	// 	c.Request.Context(),
	// 	`SELECT `+bookingColumns+` FROM bookings WHERE id = $1`,
	// 	id,
	// ))
	
	userIDValue, exists := c.Get(middleware.UserIDContextKey)
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Authentication required"})
		return
	}

	userID, ok := userIDValue.(uuid.UUID)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid authenticated user"})
		return
	}

	booking, err := scanBooking(h.DB.QueryRow(
		c.Request.Context(),
		`SELECT `+bookingColumns+`
		FROM bookings
		WHERE id=$1 AND (renter_id=$2 OR owner_id=$2)`,
		id,
		userID,
	))

	if errors.Is(err, pgx.ErrNoRows) {
		c.JSON(http.StatusNotFound, gin.H{"error": "Booking not found"})
		return
	}

	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": "Could not retrieve booking",
		})
		return
	}

	c.JSON(http.StatusOK, booking)
}

func (h *BookingHandler) CheckAvailability(c *gin.Context) {
	vehicleID, err := uuid.Parse(c.Param("vehicleID"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid vehicle ID"})
		return
	}

	startAt, err := time.Parse(time.RFC3339, c.Query("start_at"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "start_at must use RFC3339 format",
		})
		return
	}

	endAt, err := time.Parse(time.RFC3339, c.Query("end_at"))
	if err != nil || !endAt.After(startAt) {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "Invalid end_at value",
		})
		return
	}

	var available bool

	err = h.DB.QueryRow(
		c.Request.Context(),
		`SELECT NOT EXISTS (
			SELECT 1
			FROM bookings
			WHERE vehicle_id = $1
			  AND status IN ('PENDING', 'CONFIRMED')
			  AND tstzrange(start_at, end_at, '[)')
			      && tstzrange($2, $3, '[)')
		)`,
		vehicleID,
		startAt,
		endAt,
	).Scan(&available)

	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": "Could not check vehicle availability",
		})
		return
	}

	c.JSON(http.StatusOK, models.AvailabilityResponse{
		Available: available,
	})
}

type UpdateBookingStatusRequest struct {
	Status string `json:"status" binding:"required"`
}

func (h *BookingHandler) UpdateBookingStatus(c *gin.Context) {
	bookingID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid booking ID"})
		return
	}

	// TEMPORARY: replace this header with authenticated identity
	// from JWT middleware before production.
	// actorID, err := uuid.Parse(c.GetHeader("X-Actor-ID"))
	// if err != nil {
	// 	c.JSON(http.StatusUnauthorized, gin.H{
	// 		"error": "Valid X-Actor-ID header required",
	// 	})
	// 	return
	// }
		actorIDValue, exists := c.Get(middleware.UserIDContextKey)
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Authentication required"})
		return
	}

	actorID, ok := actorIDValue.(uuid.UUID)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid authenticated user"})
		return
	}

	var req UpdateBookingStatusRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "Invalid status update request",
		})
		return
	}

	req.Status = strings.ToUpper(strings.TrimSpace(req.Status))

	if req.Status != "CONFIRMED" &&
		req.Status != "REJECTED" &&
		req.Status != "CANCELLED" {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "Unsupported status transition",
		})
		return
	}

	query := `
		UPDATE bookings
		SET status = $1, updated_at = NOW()
		WHERE id = $2
		  AND (
		    (
		      owner_id = $3
		      AND status = 'PENDING'
		      AND $1 IN ('CONFIRMED', 'REJECTED')
		    )
		    OR
		    (
		      renter_id = $3
		      AND status IN ('PENDING', 'CONFIRMED')
		      AND $1 = 'CANCELLED'
		    )
		  )
		RETURNING ` + bookingColumns

	booking, err := scanBooking(h.DB.QueryRow(
		c.Request.Context(),
		query,
		req.Status,
		bookingID,
		actorID,
	))

	if errors.Is(err, pgx.ErrNoRows) {
		var exists bool

		err = h.DB.QueryRow(
			c.Request.Context(),
			`SELECT EXISTS(SELECT 1 FROM bookings WHERE id = $1)`,
			bookingID,
		).Scan(&exists)

		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{
				"error": "Could not verify booking",
			})
			return
		}

		if !exists {
			c.JSON(http.StatusNotFound, gin.H{
				"error": "Booking not found",
			})
			return
		}

		c.JSON(http.StatusConflict, gin.H{
			"error": "You are not permitted to perform this status transition",
		})
		return
	}

	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": "Could not update booking status",
		})
		return
	}

	c.JSON(http.StatusOK, booking)
}

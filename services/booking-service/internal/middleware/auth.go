package middleware

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/MicahParks/keyfunc/v3"
	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
)

const UserIDContextKey = "authenticated_user_id"

type Authenticator struct {
	issuer   string
	audience string
	jwks     keyfunc.Keyfunc
	cancel   context.CancelFunc
}

func NewAuthenticator() (*Authenticator, error) {
	issuer := strings.TrimRight(os.Getenv("KEYCLOAK_ISSUER"), "/")
	jwksURL := os.Getenv("KEYCLOAK_JWKS_URL")
	audience := os.Getenv("JWT_AUDIENCE")

	if issuer == "" || jwksURL == "" || audience == "" {
		return nil, fmt.Errorf("KEYCLOAK_ISSUER, KEYCLOAK_JWKS_URL and JWT_AUDIENCE are required")
	}

	ctx, cancel := context.WithCancel(context.Background())

	jwks, err := keyfunc.NewDefaultCtx(ctx, []string{jwksURL})
	if err != nil {
		cancel()
		return nil, fmt.Errorf("initialize Keycloak JWKS: %w", err)
	}

	return &Authenticator{
		issuer:   issuer,
		audience: audience,
		jwks:     jwks,
		cancel:   cancel,
	}, nil
}

func (a *Authenticator) Close() {
	if a.cancel != nil {
		a.cancel()
	}
}

func (a *Authenticator) Middleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		authHeader := c.GetHeader("Authorization")

		if !strings.HasPrefix(authHeader, "Bearer ") {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"error": "Bearer token required",
			})
			return
		}

		tokenString := strings.TrimSpace(strings.TrimPrefix(authHeader, "Bearer "))
		if tokenString == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"error": "Bearer token required",
			})
			return
		}

		claims := &jwt.RegisteredClaims{}

		token, err := jwt.ParseWithClaims(
			tokenString,
			claims,
			a.jwks.Keyfunc,
			jwt.WithValidMethods([]string{"RS256"}),
			jwt.WithIssuer(a.issuer),
			jwt.WithAudience(a.audience),
			jwt.WithExpirationRequired(),
			jwt.WithLeeway(30*time.Second),
		)

		if err != nil || token == nil || !token.Valid {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"error": "Invalid or expired access token",
			})
			return
		}

		userID, err := uuid.Parse(claims.Subject)
		if err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{
				"error": "Invalid user identity in access token",
			})
			return
		}

		c.Set(UserIDContextKey, userID)
		c.Next()
	}
}

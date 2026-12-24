package com.diasporum.backend.platform.api.error;

import static org.junit.jupiter.api.Assertions.assertEquals;

import jakarta.servlet.ServletException;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

class ApiExceptionHandlerTest {

    private final ApiExceptionHandler handler = new ApiExceptionHandler();
    private final MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/shop/products");

    @Test
    void missingRequiredParameterIsABadRequestNamingTheParameter() {
        ResponseEntity<ApiError> response = handler.handleMissingParameter(
                new MissingServletRequestParameterException("marketCountryId", "UUID"), request);

        assertEquals(400, response.getStatusCode().value());
        assertEquals("VALIDATION_FAILED", response.getBody().code());
        assertEquals("Required", response.getBody().fieldErrors().get("marketCountryId"));
    }

    @Test
    void unknownRouteIsNotFound() {
        ResponseEntity<ApiError> response = handler.handleServletException(
                new NoResourceFoundException(HttpMethod.GET, "/api/v1/nope", "api/v1/nope"), request);

        assertEquals(404, response.getStatusCode().value());
        assertEquals(404, response.getBody().status());
    }

    @Test
    void wrongMethodIsMethodNotAllowed() {
        ResponseEntity<ApiError> response = handler.handleServletException(
                new HttpRequestMethodNotSupportedException("DELETE", List.of("GET", "PATCH")), request);

        assertEquals(405, response.getStatusCode().value());
    }

    @Test
    void unsupportedBodyTypeIsUnsupportedMediaType() {
        ResponseEntity<ApiError> response = handler.handleServletException(
                new HttpMediaTypeNotSupportedException(MediaType.TEXT_PLAIN, List.of(MediaType.APPLICATION_JSON)),
                request);

        assertEquals(415, response.getStatusCode().value());
    }

    @Test
    void otherServletExceptionsStayInternalErrors() {
        ResponseEntity<ApiError> response = handler.handleServletException(new ServletException("boom"), request);

        assertEquals(500, response.getStatusCode().value());
        assertEquals("INTERNAL_ERROR", response.getBody().code());
    }
}

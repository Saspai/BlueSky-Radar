FROM python:3.12-slim
WORKDIR /radar
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY data ./data
COPY app ./app
# BlueSky and the app store downloads and imported airways in their own folders
RUN useradd --create-home radar && chown -R radar /radar
USER radar
ENV PYTHONUNBUFFERED=1 PYTHONUTF8=1 PYTHONDONTWRITEBYTECODE=1
EXPOSE 8642
CMD ["python", "app/server.py", "--workdir", "data", "--no-browser", "--host", "0.0.0.0"]
